import { formatReference } from '../core/canon.js';
import { parseBibleReference } from '../core/bible-refs.js';
import {
  getPersonLineageContext,
  searchPeople,
  formatBiblicalYear,
  formatGenderLabel,
  hasPeopleDb
} from '../formats/people-service.js';
import {
  buildFamilyDiagramLayout,
  renderFamilyDiagramSvgContent,
  formatLifespanShort
} from './people-family-diagram.js';
import {
  renderPersonTimelineSectionHtml,
  renderPersonMentionsSectionHtml
} from './people-timeline-chart.js';
import { appLogger } from '../core/logger.js';

const COL_STEP = 178;
const ROW_STEP = 48;
const MIN_SCALE = 0.25;
const MAX_SCALE = 2.4;
const MAX_BATCH_EXPAND_NODES = 200;

let activeOverlay = null;
let activeCleanup = null;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function ensurePeopleStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('people-tree-stylesheet')) return;
  const link = document.createElement('link');
  link.id = 'people-tree-stylesheet';
  link.rel = 'stylesheet';
  link.href = 'css/people-tree.css';
  document.head.appendChild(link);
}

export function closePeopleTreeModal() {
  if (typeof activeCleanup === 'function') {
    try {
      activeCleanup();
    } catch (err) {
      // Ignora erro na limpeza
    }
    activeCleanup = null;
  }
  if (activeOverlay) {
    activeOverlay.remove();
    activeOverlay = null;
  }
}

function buildDictionaryFallbackTerms(displayName, originalName) {
  const fallbacks = [];
  const primary = String(displayName || '').trim();
  const orig = String(originalName || '').trim();

  const pushUnique = (val) => {
    const clean = String(val || '').trim();
    if (!clean) return;
    if (clean.toLowerCase() === primary.toLowerCase()) return;
    if (!fallbacks.some((x) => x.toLowerCase() === clean.toLowerCase())) {
      fallbacks.push(clean);
    }
  };

  const strippedParen = primary.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
  pushUnique(strippedParen);

  const relMatch = /^(?:Filh[oa]s?|Pai|Mãe|Esposa|Irmã|Irmão)\s+de\s+([^,]+?)(?:\s+e\s+.+)?$/i.exec(strippedParen);
  if (relMatch && relMatch[1]) {
    pushUnique(relMatch[1]);
  }

  pushUnique(orig);
  return fallbacks;
}

function resolveRefNavigationTarget(rawRef, forcedBook = 0) {
  const parsed = parseBibleReference(rawRef, { allowChapterOnly: true });
  if (parsed) return parsed;

  const b = Number(forcedBook) || 0;
  if (b > 0) {
    const m = /(\d+)\s*:\s*(\d+)/.exec(String(rawRef || ''));
    if (m) {
      return {
        book: b,
        chapter: Number(m[1]) || 1,
        verse: Number(m[2]) || 1
      };
    }
  }
  return null;
}

function getDisplayRootNode(context, showFullRoot) {
  if (!context || !context.treeRecord || !context.treeRecord.root) return null;
  if (showFullRoot) return context.treeRecord.root;

  const pathIds = Array.isArray(context.pathIds) ? context.pathIds : [];
  if (!pathIds.length) return context.treeRecord.root;

  const startIdx = Math.max(0, pathIds.length - 3);
  const startId = pathIds[startIdx];
  return context.treeRecord.nodesById.get(startId) || context.treeRecord.root;
}

function buildDefaultExpandedSet(context, displayRoot) {
  const expanded = new Set();
  if (!context || !displayRoot) return expanded;

  const pathIds = Array.isArray(context.pathIds) ? context.pathIds : [];
  let started = false;

  for (const id of pathIds) {
    if (id === displayRoot.id) started = true;
    if (started) {
      expanded.add(id);
    }
  }

  if (context.person && context.person.id) {
    expanded.add(context.person.id);
  }
  return expanded;
}

function buildVisibleTreeLayout(displayRoot, expandedIds) {
  if (!displayRoot) {
    return {
      nodes: [],
      links: [],
      byId: new Map(),
      bounds: { minX: 0, maxX: 0, minY: 0, maxY: 0 }
    };
  }

  const nodes = [];
  const links = [];
  const byId = new Map();
  let leafIndex = 0;

  function walk(node, depth) {
    const hasChildren = Array.isArray(node.children) && node.children.length > 0;
    const isExpanded = hasChildren && expandedIds.has(node.id);
    const visChildren = isExpanded ? node.children : [];

    let y = 0;
    const laidOutChildren = [];

    if (!visChildren.length) {
      y = leafIndex * ROW_STEP;
      leafIndex++;
    } else {
      for (const child of visChildren) {
        laidOutChildren.push(walk(child, depth + 1));
      }
      y = (laidOutChildren[0].y + laidOutChildren[laidOutChildren.length - 1].y) / 2;
    }

    const partners = Array.isArray(node.partners) ? node.partners : [];
    const subBits = [];
    const span = formatLifespanShort(node.birthYear, node.deathYear);
    if (span) subBits.push(span);
    if (partners.length) {
      const pPreview = partners.slice(0, 2).map((pt) => pt.name).join(', ');
      const extra = partners.length > 2 ? ` +${partners.length - 2}` : '';
      subBits.push(`⚭ ${pPreview}${extra}`);
    }

    const item = {
      id: node.id,
      name: node.name,
      originalName: node.originalName || '',
      gender: node.gender || '',
      sublabel: subBits.join(' • '),
      parentId: node.parentId,
      depth,
      x: depth * COL_STEP,
      y,
      hasChildren,
      isExpanded,
      childCount: hasChildren ? node.children.length : 0,
      descendantCount: node.descendantCount || 0
    };

    nodes.push(item);
    byId.set(item.id, item);

    for (const childItem of laidOutChildren) {
      links.push({ source: item, target: childItem });
    }

    return item;
  }

  walk(displayRoot, 0);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const n of nodes) {
    if (n.x < minX) minX = n.x;
    if (n.x > maxX) maxX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.y > maxY) maxY = n.y;
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    maxX = 0;
    minY = 0;
    maxY = 0;
  }

  return {
    nodes,
    links,
    byId,
    bounds: { minX: minX - 20, maxX: maxX + 165, minY: minY - 28, maxY: maxY + 34 }
  };
}

function buildFlatVisibleList(displayRoot, expandedIds) {
  const out = [];
  if (!displayRoot) return out;

  function walk(node, depth) {
    const hasChildren = Array.isArray(node.children) && node.children.length > 0;
    const isExpanded = hasChildren && expandedIds.has(node.id);
    out.push({
      id: node.id,
      name: node.name,
      originalName: node.originalName || '',
      gender: node.gender || '',
      partners: Array.isArray(node.partners) ? node.partners : [],
      depth,
      hasChildren,
      isExpanded,
      childCount: hasChildren ? node.children.length : 0,
      descendantCount: node.descendantCount || 0
    });
    if (isExpanded) {
      for (const child of node.children) {
        walk(child, depth + 1);
      }
    }
  }

  walk(displayRoot, 0);
  return out;
}

function resolveInitialViewMode(initialMode) {
  if (initialMode === 'list') return 'list';
  if (initialMode === 'lineage') return 'lineage';
  if (initialMode === 'timeline') return 'timeline';
  return 'family';
}

export async function openPeopleTreeModal({
  book = 0,
  chapter = 0,
  verse = 0,
  peopleList = [],
  initialPersonId = 0,
  initialMode = 'family',
  onNavigateBible = () => {},
  onLookupDictionary = () => {},
  onOpenSources = () => {}
} = {}) {
  ensurePeopleStyles();
  closePeopleTreeModal();

  const versePeople = Array.isArray(peopleList) ? peopleList.slice() : [];
  const verseRefLabel = book > 0 && chapter > 0
    ? formatReference(book, chapter, verse > 0 ? verse : 0)
    : '';

  const state = {
    viewMode: resolveInitialViewMode(initialMode),
    listSubMode: 'family', // 'family' | 'lineage'
    showFullRoot: false,
    activePersonId: Number(initialPersonId) || (versePeople[0] ? Number(versePeople[0].id) : 0),
    context: null,
    displayRoot: null,
    expandedIds: new Set(),
    expandedFamilyChildIds: new Set(),
    lineageSet: new Set(),
    history: [],
    detailCollapsed: true,
    showAllVerses: false,
    selectedVerseBook: 0,
    searchQuery: '',
    searchResults: [],
    isSearchingGlobal: false,
    loadSeq: 0,
    transform: { x: 48, y: 120, scale: 1 },
    lastLayout: null
  };

  function openNameInDictionary(displayName, originalName = '', personId = 0) {
    const primary = String(displayName || originalName || '').trim();
    if (!primary) return;
    const fallbackTerms = buildDictionaryFallbackTerms(primary, originalName);
    closePeopleTreeModal();
    onLookupDictionary(primary, {
      fallbackTerms,
      originalName: String(originalName || '').trim(),
      personId: Number(personId) || 0,
      originVerse: Number(verse) || 0
    });
  }

  const overlay = document.createElement('div');
  overlay.className = 'pt-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('data-bref-skip', '1');

  overlay.innerHTML = `
    <div class="pt-modal">
      <header class="pt-header">
        <button type="button" class="pt-icon-btn" id="pt-btn-close" aria-label="Fechar" title="Fechar">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
            <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/>
          </svg>
        </button>
        <div class="pt-title-wrap">
          <span class="pt-title" id="pt-header-title">Genealogia Bíblica</span>
          <span class="pt-subtitle" id="pt-header-sub">${escapeHtml(verseRefLabel || 'Pessoas e famílias')}</span>
        </div>
        <div class="pt-mode-switch" role="tablist" aria-label="Modo de exibição">
          <button type="button" class="pt-mode-btn${state.viewMode === 'family' ? ' is-active' : ''}" data-pt-mode="family">Família</button>
          <button type="button" class="pt-mode-btn${state.viewMode === 'lineage' ? ' is-active' : ''}" data-pt-mode="lineage">Linhagem</button>
          <button type="button" class="pt-mode-btn${state.viewMode === 'timeline' ? ' is-active' : ''}" data-pt-mode="timeline">Tempo</button>
          <button type="button" class="pt-mode-btn${state.viewMode === 'list' ? ' is-active' : ''}" data-pt-mode="list">Lista</button>
        </div>
      </header>

      <div class="pt-verse-bar${versePeople.length ? '' : ' hidden'}" id="pt-verse-bar"></div>
      <div class="pt-body" id="pt-body"></div>
      <div class="pt-detail-sheet is-collapsed" id="pt-detail-sheet"></div>
    </div>
  `;

  document.body.appendChild(overlay);
  activeOverlay = overlay;

  const titleEl = overlay.querySelector('#pt-header-title');
  const subEl = overlay.querySelector('#pt-header-sub');
  const verseBarEl = overlay.querySelector('#pt-verse-bar');
  const bodyEl = overlay.querySelector('#pt-body');
  const detailSheetEl = overlay.querySelector('#pt-detail-sheet');

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape') {
      closePeopleTreeModal();
    }
  };
  window.addEventListener('keydown', onKeyDown);

  activeCleanup = () => {
    window.removeEventListener('keydown', onKeyDown);
  };

  overlay.querySelector('#pt-btn-close')?.addEventListener('click', () => {
    closePeopleTreeModal();
  });

  overlay.querySelectorAll('[data-pt-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextMode = btn.getAttribute('data-pt-mode') || 'family';
      if (state.viewMode === nextMode) return;
      state.viewMode = nextMode;
      syncModeButtons();
      updateHeader();
      renderBody({ autoFit: nextMode === 'family' || nextMode === 'lineage' });
    });
  });

  function syncModeButtons() {
    const hasFamilyGraph = Boolean(state.context && state.context.familyGraph);
    overlay.querySelectorAll('[data-pt-mode]').forEach((btn) => {
      const mode = btn.getAttribute('data-pt-mode');
      btn.classList.toggle('is-active', mode === state.viewMode);
      if (mode === 'family' && state.context && !hasFamilyGraph) {
        btn.style.display = 'none';
      } else {
        btn.style.display = '';
      }
    });
  }

  function renderVerseBar() {
    if (!verseBarEl) return;
    if (!versePeople.length) {
      verseBarEl.classList.add('hidden');
      verseBarEl.innerHTML = '';
      return;
    }

    verseBarEl.classList.remove('hidden');
    verseBarEl.innerHTML = versePeople.map((p) => {
      const isAct = Number(p.id) === Number(state.activePersonId);
      const dotCls = p.gender === 'F' ? 'pt-pill-dot pt-pill-dot--f' : 'pt-pill-dot';
      return (
        `<button type="button" class="pt-person-pill${isAct ? ' is-active' : ''}" data-pt-verse-person="${p.id}">` +
          `<span class="${dotCls}"></span>` +
          `<span>${escapeHtml(p.name)}</span>` +
        '</button>'
      );
    }).join('');
  }

  verseBarEl?.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-pt-verse-person]');
    if (!btn) return;
    const pid = Number(btn.getAttribute('data-pt-verse-person'));
    if (pid > 0) {
      selectPerson(pid, { resetExpansion: true, pushHistory: true });
    }
  });

  function updateHeader() {
    const ctx = state.context;
    const p = ctx && ctx.person;
    if (titleEl) {
      titleEl.textContent = p ? p.name : 'Genealogia Bíblica';
    }
    if (subEl) {
      const bits = [];
      if (verseRefLabel) bits.push(verseRefLabel);
      if (p && p.disambig) bits.push(p.disambig);

      if (state.viewMode === 'timeline' && p) {
        const lifeSpan = formatLifespanShort(p.birthYear, p.deathYear);
        if (lifeSpan) bits.push(lifeSpan);
        const vCount = Array.isArray(ctx.parsedVerses) ? ctx.parsedVerses.length : 0;
        const bCount = Array.isArray(ctx.versesByBook) ? ctx.versesByBook.length : 0;
        if (vCount > 0) {
          bits.push(`${vCount} vers. em ${bCount} livro${bCount === 1 ? '' : 's'}`);
        }
      } else if (state.viewMode === 'family' && ctx && ctx.familyGraph) {
        const pCount = (ctx.partnerNodes || []).length;
        const cCount = (ctx.childNodes || []).length;
        const famBits = [];
        if (pCount > 0) famBits.push(`${pCount} cônjuge${pCount > 1 ? 's' : ''}`);
        if (cCount > 0) famBits.push(`${cCount} filho${cCount > 1 ? 's' : ''}`);
        bits.push(famBits.length ? famBits.join(' • ') : 'Núcleo familiar');
      } else if (ctx && ctx.treeRecord) {
        const total = ctx.treeRecord.totalNodes || 0;
        bits.push(state.showFullRoot ? `Árvore completa (${total})` : 'Foco na linhagem');
      } else if (p) {
        bits.push('Sem parentes registrados');
      }

      subEl.textContent = bits.join(' • ') || 'Pessoas bíblicas';
    }
  }

  function applySvgTransform() {
    const viewport = bodyEl && bodyEl.querySelector('#pt-svg-viewport');
    if (!viewport) return;
    const { x, y, scale } = state.transform;
    viewport.setAttribute('transform', `translate(${x.toFixed(1)}, ${y.toFixed(1)}) scale(${scale.toFixed(3)})`);
  }

  function fitLayoutToStage(focusNodeId = 0) {
    const stage = bodyEl && bodyEl.querySelector('#pt-tree-stage');
    const layout = state.lastLayout;
    if (!stage || !layout || !layout.nodes.length) return;

    const w = stage.clientWidth || 360;
    const h = stage.clientHeight || 420;
    const padX = 32;
    const padY = 34;
    const contentW = Math.max(180, layout.bounds.maxX - layout.bounds.minX);
    const contentH = Math.max(90, layout.bounds.maxY - layout.bounds.minY);

    let scale = Math.min((w - padX * 2) / contentW, (h - padY * 2) / contentH);
    scale = Math.max(MIN_SCALE, Math.min(1.12, scale));

    const focusNode = focusNodeId ? layout.byId.get(focusNodeId) : null;
    let tx = (w - contentW * scale) / 2 - layout.bounds.minX * scale;
    let ty = (h - contentH * scale) / 2 - layout.bounds.minY * scale;

    if (focusNode && scale < 0.62) {
      scale = 0.85;
      tx = Math.round(w * 0.36 - focusNode.x * scale);
      ty = Math.round(h * 0.5 - focusNode.y * scale);
    }

    state.transform = { x: tx, y: ty, scale };
    applySvgTransform();
  }

  function zoomAroundCenter(factor) {
    const stage = bodyEl && bodyEl.querySelector('#pt-tree-stage');
    if (!stage) return;
    const cx = (stage.clientWidth || 360) / 2;
    const cy = (stage.clientHeight || 420) / 2;
    const prevScale = state.transform.scale;
    const nextScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, prevScale * factor));
    const ratio = nextScale / prevScale;

    state.transform = {
      scale: nextScale,
      x: cx - (cx - state.transform.x) * ratio,
      y: cy - (cy - state.transform.y) * ratio
    };
    applySvgTransform();
  }

  function expandOneLevelVisible() {
    if (state.viewMode === 'family') {
      const unions = (state.context && state.context.familyGraph && state.context.familyGraph.unions) || [];
      let changed = false;
      for (const u of unions) {
        for (const ch of u.children || []) {
          if (Array.isArray(ch.grandchildren) && ch.grandchildren.length > 0) {
            if (!state.expandedFamilyChildIds.has(ch.id)) {
              state.expandedFamilyChildIds.add(ch.id);
              changed = true;
            }
          }
        }
      }
      if (changed) renderBody({ autoFit: true });
      return;
    }

    if (!state.displayRoot) return;
    const currentVisible = buildFlatVisibleList(state.displayRoot, state.expandedIds);
    let projected = currentVisible.length;

    for (const item of currentVisible) {
      if (item.hasChildren && !item.isExpanded) {
        if (projected + item.childCount > MAX_BATCH_EXPAND_NODES) continue;
        state.expandedIds.add(item.id);
        projected += item.childCount;
      }
    }
    renderBody({ autoFit: true });
  }

  function collapseToActiveLineage() {
    if (state.viewMode === 'family') {
      if (state.expandedFamilyChildIds.size > 0) {
        state.expandedFamilyChildIds.clear();
        renderBody({ autoFit: true });
      }
      return;
    }

    if (!state.context || !state.displayRoot) return;
    state.expandedIds = buildDefaultExpandedSet(state.context, state.displayRoot);
    renderBody({ autoFit: true });
  }

  function hasAnyExpandableGrandchild() {
    const unions = (state.context && state.context.familyGraph && state.context.familyGraph.unions) || [];
    for (const u of unions) {
      for (const ch of u.children || []) {
        if (Array.isArray(ch.grandchildren) && ch.grandchildren.length > 0) {
          return true;
        }
      }
    }
    return false;
  }

  function renderTimelineMode() {
    if (!bodyEl) return;

    if (!state.context || !state.context.person) {
      bodyEl.innerHTML = `
        <div class="pt-empty-card">
          <h3>Nenhuma pessoa selecionada</h3>
          <p>Use o modo <strong>Lista</strong> para pesquisar qualquer personagem bíblico.</p>
        </div>
      `;
      return;
    }

    const tlHtml = renderPersonTimelineSectionHtml(state.context);
    const mentionsHtml = renderPersonMentionsSectionHtml(state.context, {
      selectedBook: state.selectedVerseBook,
      showAllVerses: state.showAllVerses
    });
    const sourceFoot = state.context.sourceAttribution
      ? `<div style="font-size:11px;color:var(--text-muted,#76808c);text-align:center;padding:4px 0 8px;">Fonte: ${escapeHtml(state.context.sourceAttribution)} • Cronologia tradicional</div>`
      : '';
    const canGoBack = state.history.length > 0;

    bodyEl.innerHTML = `
      <div class="pt-tl-scroll" id="pt-tl-scroll">
        <div class="pt-tl-inner">
          ${tlHtml}
          ${mentionsHtml}
          ${sourceFoot}
        </div>
      </div>
      <button type="button" class="pt-back-fab" id="pt-tl-back-fab" title="${canGoBack ? 'Pessoa anterior' : 'Fechar'}" aria-label="${canGoBack ? 'Voltar pessoa anterior' : 'Fechar'}">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
          <path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/>
        </svg>
      </button>
    `;

    bodyEl.querySelector('#pt-tl-back-fab')?.addEventListener('click', () => {
      if (state.history.length > 0) {
        const prevId = state.history.pop();
        selectPerson(prevId, { resetExpansion: true, pushHistory: false });
      } else {
        closePeopleTreeModal();
      }
    });

    bodyEl.querySelector('#pt-tl-scroll')?.addEventListener('click', (ev) => {
      const jumpBtn = ev.target.closest('[data-pt-jump-person]');
      if (jumpBtn) {
        const pid = Number(jumpBtn.getAttribute('data-pt-jump-person'));
        if (pid > 0) {
          selectPerson(pid, { resetExpansion: true, pushHistory: true });
        }
        return;
      }

      const bookBtn = ev.target.closest('[data-pt-book-filter]');
      if (bookBtn) {
        state.selectedVerseBook = Number(bookBtn.getAttribute('data-pt-book-filter')) || 0;
        state.showAllVerses = false;
        renderTimelineMode();
        return;
      }

      if (ev.target.closest('#pt-more-verses')) {
        state.showAllVerses = true;
        renderTimelineMode();
        return;
      }

      const refBtn = ev.target.closest('[data-pt-verse-ref]');
      if (refBtn) {
        const rawRef = refBtn.getAttribute('data-pt-verse-ref') || '';
        const forcedBook = Number(refBtn.getAttribute('data-pt-verse-book')) || 0;
        const parsed = resolveRefNavigationTarget(rawRef, forcedBook);
        if (parsed) {
          closePeopleTreeModal();
          onNavigateBible(parsed);
        }
      }
    });
  }

  function renderDiagramMode({ autoFit = false } = {}) {
    if (!bodyEl) return;

    if (!hasPeopleDb()) {
      bodyEl.innerHTML = `
        <div class="pt-empty-card">
          <h3>Banco de pessoas não configurado</h3>
          <p>Selecione o arquivo <strong>peopledata.mybible</strong> em Configurações → Fontes ou aguarde o build com a base Theographic.</p>
          <div style="margin-top:12px;">
            <button type="button" class="primary-btn" id="pt-go-sources">Configurar Fontes</button>
          </div>
        </div>
      `;
      bodyEl.querySelector('#pt-go-sources')?.addEventListener('click', () => {
        closePeopleTreeModal();
        onOpenSources();
      });
      return;
    }

    if (!state.context || !state.context.person) {
      bodyEl.innerHTML = `
        <div class="pt-empty-card">
          <h3>Nenhuma pessoa selecionada</h3>
          <p>Use o modo <strong>Lista</strong> para pesquisar qualquer personagem bíblico.</p>
        </div>
      `;
      return;
    }

    const isFamilyView = state.viewMode === 'family' && Boolean(state.context.familyGraph);
    let linksSvg = '';
    let nodesSvg = '';

    if (isFamilyView) {
      const famLayout = buildFamilyDiagramLayout(state.context, state.expandedFamilyChildIds);
      state.lastLayout = famLayout;
      const rendered = renderFamilyDiagramSvgContent(famLayout);
      linksSvg = rendered.linksSvg;
      nodesSvg = rendered.nodesSvg;
    } else {
      const activePerson = state.context.person;
      const displayRoot = state.displayRoot || {
        id: activePerson.id,
        name: activePerson.name,
        originalName: activePerson.originalName || '',
        gender: activePerson.gender || '',
        birthYear: activePerson.birthYear || '',
        deathYear: activePerson.deathYear || '',
        partners: state.context.partnerNodes || [],
        parentId: 0,
        children: [],
        descendantCount: 0
      };

      const layout = buildVisibleTreeLayout(displayRoot, state.expandedIds);
      state.lastLayout = layout;

      const labelHaloStyle = 'paint-order:stroke;stroke:var(--bg-main,#ffffff);stroke-width:4px;stroke-linejoin:round;';

      linksSvg = layout.links.map(({ source, target }) => {
        const isLineage = state.lineageSet.has(source.id) && state.lineageSet.has(target.id);
        const mx = (source.x + target.x) / 2;
        const d = `M ${source.x} ${source.y} C ${mx} ${source.y}, ${mx} ${target.y}, ${target.x} ${target.y}`;
        return `<path class="pt-link${isLineage ? ' pt-link--lineage' : ''}" d="${d}" />`;
      }).join('');

      nodesSvg = layout.nodes.map((n) => {
        const isActive = n.id === state.activePersonId;
        const isLineage = state.lineageSet.has(n.id);
        const isFemale = n.gender === 'F';
        const isCollapsedWithKids = n.hasChildren && !n.isExpanded;

        let circleCls = 'pt-node-circle ';
        if (isLineage) {
          circleCls += isCollapsedWithKids ? 'pt-node-circle--lineage-collapsed' : 'pt-node-circle--lineage';
        } else if (isFemale) {
          circleCls += isCollapsedWithKids ? 'pt-node-circle--female-collapsed' : 'pt-node-circle--female';
        } else {
          circleCls += isCollapsedWithKids ? 'pt-node-circle--collapsed' : 'pt-node-circle--open';
        }

        const labelCls = `pt-node-label${isActive ? ' pt-node-label--lineage' : ''}`;
        const countText = isCollapsedWithKids ? ` (+${n.childCount})` : '';
        const nameY = n.sublabel ? -5 : 0;
        const subSvg = n.sublabel
          ? `<text class="pt-node-sublabel" style="${labelHaloStyle}" x="13" y="10">${escapeHtml(n.sublabel)}</text>`
          : '';

        return (
          `<g class="pt-node" data-pt-node-id="${n.id}" transform="translate(${n.x}, ${n.y})">` +
            `<rect class="pt-node-hit" x="-14" y="-19" width="160" height="38" rx="8" />` +
            (isActive ? '<circle class="pt-node-halo" r="10.5" cx="0" cy="0" />' : '') +
            `<circle class="${circleCls}" r="6.8" cx="0" cy="0" />` +
            `<text class="${labelCls}" style="${labelHaloStyle}" x="13" y="${nameY}">${escapeHtml(n.name)}${countText ? `<tspan class="pt-node-count">${escapeHtml(countText)}</tspan>` : ''}</text>` +
            subSvg +
          '</g>'
        );
      }).join('');
    }

    const hasTree = Boolean(state.context.treeRecord);
    const showExpandBtns = isFamilyView ? hasAnyExpandableGrandchild() : hasTree;
    const canGoBack = state.history.length > 0;
    const attribText = isFamilyView
      ? 'Toque em um nome para focar • +N expande netos'
      : (hasTree ? 'Toque em um nó para expandir ou recolher' : 'Sem árvore genealógica registrada');

    const legendHtml = isFamilyView
      ? `
        <div class="pt-legend-bar" aria-hidden="true">
          <span class="pt-legend-item"><span class="pt-legend-swatch pt-legend-swatch--spouse"></span>Cônjuge</span>
          <span class="pt-legend-item"><span class="pt-legend-swatch pt-legend-swatch--lineage"></span>Pais</span>
          <span class="pt-legend-item"><span class="pt-legend-swatch pt-legend-swatch--child"></span>Filhos</span>
        </div>
      `
      : '';

    bodyEl.innerHTML = `
      <div class="pt-tree-stage" id="pt-tree-stage">
        <svg class="pt-tree-svg" id="pt-tree-svg">
          <g id="pt-svg-viewport">
            <g class="pt-links-layer">${linksSvg}</g>
            <g class="pt-nodes-layer">${nodesSvg}</g>
          </g>
        </svg>

        <div class="pt-fab-rail">
          ${!isFamilyView && hasTree ? `
            <button type="button" class="pt-fab-btn${state.showFullRoot ? ' is-active' : ''}" id="pt-fab-root" title="${state.showFullRoot ? 'Voltar ao foco local' : 'Mostrar árvore desde a raiz'}">
              <svg viewBox="0 0 24 24"><path d="M12 3a2.5 2.5 0 0 0-.75 4.88v2.62L6.5 14.3a2.5 2.5 0 1 0 1.25 1.56l4.25-3.4 4.25 3.4a2.5 2.5 0 1 0 1.25-1.56l-4.75-3.8V7.88A2.5 2.5 0 0 0 12 3z"/></svg>
            </button>
          ` : ''}
          ${showExpandBtns ? `
            <button type="button" class="pt-fab-btn" id="pt-fab-expand" title="${isFamilyView ? 'Expandir todos os netos' : 'Expandir mais um nível'}">
              <svg viewBox="0 0 24 24"><path d="M12 5.83L15.17 9l1.41-1.41L12 3 7.41 7.59 8.83 9 12 5.83zm0 12.34L8.83 15l-1.41 1.41L12 21l4.59-4.59L15.17 15 12 18.17z"/></svg>
            </button>
            <button type="button" class="pt-fab-btn" id="pt-fab-collapse" title="${isFamilyView ? 'Recolher netos' : 'Recolher para a linhagem ativa'}">
              <svg viewBox="0 0 24 24"><path d="M7.41 18.59L8.83 20 12 16.83 15.17 20l1.41-1.41L12 14l-4.59 4.59zm9.18-13.18L15.17 4 12 7.17 8.83 4 7.41 5.41 12 10l4.59-4.59z"/></svg>
            </button>
          ` : ''}
          <button type="button" class="pt-fab-btn" id="pt-fab-fit" title="Centralizar e ajustar zoom">
            <svg viewBox="0 0 24 24"><path d="M5 15H3v4a2 2 0 0 0 2 2h4v-2H5v-4zm0-6h2V5h4V3H5a2 2 0 0 0-2 2v4h2zm14-6h-4v2h4v4h2V5a2 2 0 0 0-2-2zm0 16h-4v2h4a2 2 0 0 0 2-2v-4h-2v4zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"/></svg>
          </button>
          <button type="button" class="pt-fab-btn" id="pt-fab-zoom-in" title="Aumentar zoom">
            <svg viewBox="0 0 24 24"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg>
          </button>
          <button type="button" class="pt-fab-btn" id="pt-fab-zoom-out" title="Diminuir zoom">
            <svg viewBox="0 0 24 24"><path d="M19 13H5v-2h14v2z"/></svg>
          </button>
          <button type="button" class="pt-fab-btn" id="pt-fab-search" title="Pesquisar outra pessoa">
            <svg viewBox="0 0 24 24"><path d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/></svg>
          </button>
        </div>

        <button type="button" class="pt-back-fab" id="pt-back-fab" title="${canGoBack ? 'Pessoa anterior' : 'Fechar'}" aria-label="${canGoBack ? 'Voltar pessoa anterior' : 'Fechar'}">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
            <path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/>
          </svg>
        </button>

        ${legendHtml}
        <div class="pt-attribution">${escapeHtml(attribText)}</div>
      </div>
    `;

    bindTreeStageEvents(isFamilyView);
    if (autoFit) {
      fitLayoutToStage(state.activePersonId);
    } else {
      applySvgTransform();
    }
  }

  function bindTreeStageEvents(isFamilyView) {
    const stage = bodyEl && bodyEl.querySelector('#pt-tree-stage');
    const svg = bodyEl && bodyEl.querySelector('#pt-tree-svg');
    if (!stage || !svg) return;

    bodyEl.querySelector('#pt-fab-root')?.addEventListener('click', () => {
      state.showFullRoot = !state.showFullRoot;
      state.displayRoot = getDisplayRootNode(state.context, state.showFullRoot);
      state.expandedIds = buildDefaultExpandedSet(state.context, state.displayRoot);
      updateHeader();
      renderBody({ autoFit: true });
    });

    bodyEl.querySelector('#pt-fab-expand')?.addEventListener('click', () => {
      expandOneLevelVisible();
    });

    bodyEl.querySelector('#pt-fab-collapse')?.addEventListener('click', () => {
      collapseToActiveLineage();
    });

    bodyEl.querySelector('#pt-fab-fit')?.addEventListener('click', () => {
      fitLayoutToStage(state.activePersonId);
    });

    bodyEl.querySelector('#pt-fab-zoom-in')?.addEventListener('click', () => {
      zoomAroundCenter(1.24);
    });

    bodyEl.querySelector('#pt-fab-zoom-out')?.addEventListener('click', () => {
      zoomAroundCenter(0.8);
    });

    bodyEl.querySelector('#pt-fab-search')?.addEventListener('click', () => {
      state.viewMode = 'list';
      syncModeButtons();
      updateHeader();
      renderBody({ autoFit: false });
      window.setTimeout(() => {
        bodyEl.querySelector('#pt-list-search')?.focus();
      }, 40);
    });

    bodyEl.querySelector('#pt-back-fab')?.addEventListener('click', () => {
      if (state.history.length > 0) {
        const prevId = state.history.pop();
        selectPerson(prevId, { resetExpansion: true, pushHistory: false });
      } else {
        closePeopleTreeModal();
      }
    });

    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let origX = 0;
    let origY = 0;
    let pinchStartDist = 0;
    let pinchStartScale = 1;
    let pinchMidX = 0;
    let pinchMidY = 0;
    let pinchOrigX = 0;
    let pinchOrigY = 0;

    function touchDist(t1, t2) {
      return Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
    }

    stage.addEventListener('touchstart', (ev) => {
      if (ev.target.closest('.pt-fab-rail, .pt-back-fab')) return;
      if (ev.touches.length === 2) {
        dragging = false;
        moved = true;
        const rect = stage.getBoundingClientRect();
        pinchStartDist = Math.max(10, touchDist(ev.touches[0], ev.touches[1]));
        pinchStartScale = state.transform.scale;
        pinchMidX = ((ev.touches[0].clientX + ev.touches[1].clientX) / 2) - rect.left;
        pinchMidY = ((ev.touches[0].clientY + ev.touches[1].clientY) / 2) - rect.top;
        pinchOrigX = state.transform.x;
        pinchOrigY = state.transform.y;
      } else if (ev.touches.length === 1) {
        dragging = true;
        moved = false;
        startX = ev.touches[0].clientX;
        startY = ev.touches[0].clientY;
        origX = state.transform.x;
        origY = state.transform.y;
      }
    }, { passive: true });

    stage.addEventListener('touchmove', (ev) => {
      if (ev.touches.length === 2 && pinchStartDist > 0) {
        ev.preventDefault();
        const curDist = touchDist(ev.touches[0], ev.touches[1]);
        const nextScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, pinchStartScale * (curDist / pinchStartDist)));
        const ratio = nextScale / pinchStartScale;
        state.transform = {
          scale: nextScale,
          x: pinchMidX - (pinchMidX - pinchOrigX) * ratio,
          y: pinchMidY - (pinchMidY - pinchOrigY) * ratio
        };
        applySvgTransform();
      } else if (dragging && ev.touches.length === 1) {
        const dx = ev.touches[0].clientX - startX;
        const dy = ev.touches[0].clientY - startY;
        if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
          moved = true;
          stage.classList.add('is-dragging');
        }
        state.transform.x = origX + dx;
        state.transform.y = origY + dy;
        applySvgTransform();
      }
    }, { passive: false });

    stage.addEventListener('touchend', () => {
      dragging = false;
      pinchStartDist = 0;
      stage.classList.remove('is-dragging');
    });

    stage.addEventListener('mousedown', (ev) => {
      if (ev.button !== 0 || ev.target.closest('.pt-fab-rail, .pt-back-fab')) return;
      dragging = true;
      moved = false;
      startX = ev.clientX;
      startY = ev.clientY;
      origX = state.transform.x;
      origY = state.transform.y;
    });

    stage.addEventListener('mousemove', (ev) => {
      if (!dragging) return;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
        moved = true;
        stage.classList.add('is-dragging');
      }
      state.transform.x = origX + dx;
      state.transform.y = origY + dy;
      applySvgTransform();
    });

    stage.addEventListener('mouseup', () => {
      dragging = false;
      stage.classList.remove('is-dragging');
    });

    stage.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      zoomAroundCenter(ev.deltaY < 0 ? 1.12 : 0.89);
    }, { passive: false });

    svg.addEventListener('click', (ev) => {
      if (moved) {
        moved = false;
        return;
      }

      if (isFamilyView) {
        const toggleG = ev.target.closest('[data-pt-fam-toggle]');
        if (toggleG) {
          ev.stopPropagation();
          const cid = Number(toggleG.getAttribute('data-pt-fam-toggle'));
          if (cid > 0) {
            if (state.expandedFamilyChildIds.has(cid)) {
              state.expandedFamilyChildIds.delete(cid);
            } else {
              state.expandedFamilyChildIds.add(cid);
            }
            renderBody({ autoFit: false });
          }
          return;
        }

        const focusG = ev.target.closest('[data-pt-fam-focus]');
        if (!focusG) return;
        const pid = Number(focusG.getAttribute('data-pt-fam-focus'));
        if (pid <= 0) return;

        if (pid === state.activePersonId) {
          state.detailCollapsed = !state.detailCollapsed;
          renderDetailSheet();
        } else {
          selectPerson(pid, { resetExpansion: true, pushHistory: true });
        }
        return;
      }

      const nodeG = ev.target.closest('.pt-node[data-pt-node-id]');
      if (!nodeG) return;
      const pid = Number(nodeG.getAttribute('data-pt-node-id'));
      if (pid <= 0) return;

      const treeRec = state.context && state.context.treeRecord;
      const nodeObj = treeRec && treeRec.nodesById.get(pid);
      const hasKids = Boolean(nodeObj && Array.isArray(nodeObj.children) && nodeObj.children.length > 0);

      if (hasKids) {
        if (state.expandedIds.has(pid)) {
          state.expandedIds.delete(pid);
        } else {
          state.expandedIds.add(pid);
        }
      }

      if (pid === state.activePersonId) {
        renderBody({ autoFit: false });
      } else {
        selectPerson(pid, { resetExpansion: false, pushHistory: true, keepCurrentTreeViewport: true });
      }
    });
  }

  function buildPersonListRowHtml(p, {
    rowClass = '',
    badgeText = '',
    badgeClass = '',
    indentPx = 8,
    dotClass = ''
  } = {}) {
    const years = formatLifespanShort(p.birthYear, p.deathYear);
    const dot = dotClass || (p.gender === 'F' ? 'pt-pill-dot pt-pill-dot--f' : 'pt-pill-dot');
    const subParts = [];
    if (p.disambig) subParts.push(p.disambig);
    if (years) subParts.push(years);

    return `
      <div class="pt-tree-list-row${rowClass ? ` ${rowClass}` : ''}" style="padding-left:${indentPx}px;">
        <button
          type="button"
          class="pt-list-name-btn"
          data-pt-list-dict-name="${escapeHtml(p.name)}"
          data-pt-list-dict-orig="${escapeHtml(p.originalName || '')}"
          data-pt-list-dict-id="${p.id}"
          title="Abrir ${escapeHtml(p.name)} no dicionário"
        >
          <span class="${dot}"></span>
          <span>${escapeHtml(p.name)}</span>
          ${subParts.length ? `<span class="pt-list-subtag">${escapeHtml(subParts.join(' • '))}</span>` : ''}
        </button>
        ${badgeText ? `<span class="pt-list-badge${badgeClass ? ` ${badgeClass}` : ''}">${escapeHtml(badgeText)}</span>` : ''}
        <button type="button" class="pt-mini-btn" data-pt-list-tree="${p.id}" title="Ver família de ${escapeHtml(p.name)}">Família</button>
      </div>
    `;
  }

  function buildFamilyStructuredListHtml(ctx) {
    const sections = [];
    const p = ctx.person;

    sections.push('<div class="pt-list-section-head">Em foco</div>');
    sections.push(buildPersonListRowHtml(p, {
      rowClass: 'is-active',
      badgeText: formatGenderLabel(p.gender)
    }));

    const parents = [];
    if (ctx.fatherNode) parents.push({ person: ctx.fatherNode, role: 'Pai' });
    if (ctx.motherNode) parents.push({ person: ctx.motherNode, role: 'Mãe' });
    if (parents.length) {
      sections.push(`<div class="pt-list-section-head">Pais (${parents.length})</div>`);
      for (const item of parents) {
        sections.push(buildPersonListRowHtml(item.person, {
          rowClass: 'is-lineage',
          badgeText: item.role
        }));
      }
    }

    const unions = Array.isArray(ctx.unions) ? ctx.unions : [];
    if (unions.length) {
      const totalPartners = (ctx.partnerNodes || []).length;
      const totalChildren = (ctx.childNodes || []).length;
      sections.push(
        `<div class="pt-list-section-head">Cônjuges e Filhos (${totalPartners} cônjuge${totalPartners === 1 ? '' : 's'} • ${totalChildren} filho${totalChildren === 1 ? '' : 's'})</div>`
      );

      for (const u of unions) {
        if (u.partner) {
          const spouseRole = u.partner.gender === 'F' ? 'Esposa / Parceira' : (u.partner.gender === 'M' ? 'Marido / Parceiro' : 'Cônjuge');
          sections.push(buildPersonListRowHtml(u.partner, {
            rowClass: 'is-spouse',
            dotClass: 'pt-pill-dot pt-pill-dot--spouse',
            badgeText: spouseRole,
            badgeClass: 'pt-list-badge--spouse'
          }));
        }
        for (const ch of u.children || []) {
          const childBadge = ch.childCount > 0 ? `${ch.childCount} filho(s)` : (ch.gender === 'F' ? 'Filha' : 'Filho');
          sections.push(buildPersonListRowHtml(ch, {
            indentPx: u.partner ? 26 : 14,
            badgeText: childBadge
          }));
        }
      }
    }

    const siblings = Array.isArray(ctx.siblingNodes) ? ctx.siblingNodes : [];
    if (siblings.length) {
      sections.push(`<div class="pt-list-section-head">Irmãos (${siblings.length})</div>`);
      for (const sib of siblings.slice(0, 30)) {
        const sibBadge = sib.siblingKind === 'paternal'
          ? 'Meio-irmão (pai)'
          : (sib.siblingKind === 'maternal' ? 'Meio-irmão (mãe)' : (sib.gender === 'F' ? 'Irmã' : 'Irmão'));
        sections.push(buildPersonListRowHtml(sib, { badgeText: sibBadge }));
      }
    }

    return sections.join('');
  }

  function renderListMode() {
    if (!bodyEl) return;

    if (!hasPeopleDb()) {
      bodyEl.innerHTML = `
        <div class="pt-empty-card">
          <h3>Banco de pessoas não configurado</h3>
          <p>Selecione o arquivo <strong>peopledata.mybible</strong> em Configurações → Fontes.</p>
          <div style="margin-top:12px;">
            <button type="button" class="primary-btn" id="pt-go-sources">Configurar Fontes</button>
          </div>
        </div>
      `;
      bodyEl.querySelector('#pt-go-sources')?.addEventListener('click', () => {
        closePeopleTreeModal();
        onOpenSources();
      });
      return;
    }

    const q = state.searchQuery.trim();
    const ctx = state.context;
    const hasFamilyGraph = Boolean(ctx && ctx.familyGraph);
    const hasTree = Boolean(ctx && ctx.treeRecord && state.displayRoot);
    const activeListView = (hasFamilyGraph && state.listSubMode === 'family') ? 'family' : 'lineage';

    let rowsHtml = '';

    if (q) {
      if (state.isSearchingGlobal) {
        rowsHtml = '<div class="pt-empty-card"><p>Pesquisando pessoas...</p></div>';
      } else if (!state.searchResults.length) {
        rowsHtml = `<div class="pt-empty-card"><p>Nenhuma pessoa encontrada para "<strong>${escapeHtml(q)}</strong>".</p></div>`;
      } else {
        rowsHtml = state.searchResults.map((p) => {
          const isAct = p.id === state.activePersonId;
          const years = formatLifespanShort(p.birthYear, p.deathYear);
          const badge = years || formatGenderLabel(p.gender);
          return buildPersonListRowHtml(p, {
            rowClass: isAct ? 'is-active' : '',
            badgeText: badge
          });
        }).join('');
      }
    } else if (activeListView === 'family' && ctx && ctx.person) {
      rowsHtml = buildFamilyStructuredListHtml(ctx);
    } else if (hasTree) {
      const flat = buildFlatVisibleList(state.displayRoot, state.expandedIds);
      rowsHtml = flat.map((item) => {
        const isAct = item.id === state.activePersonId;
        const isLineage = state.lineageSet.has(item.id);
        const padLeft = Math.min(item.depth * 18, 180) + 6;
        const rowCls = [
          'pt-tree-list-row',
          isLineage ? 'is-lineage' : '',
          isAct ? 'is-active' : ''
        ].filter(Boolean).join(' ');

        const toggleChar = item.hasChildren ? (item.isExpanded ? '▾' : '▸') : '•';
        const partnerHint = item.partners.length
          ? `⚭ ${item.partners.slice(0, 2).map((pt) => pt.name).join(', ')}${item.partners.length > 2 ? ` +${item.partners.length - 2}` : ''}`
          : '';

        return `
          <div class="${rowCls}" style="padding-left:${padLeft}px;">
            <button
              type="button"
              class="pt-list-toggle${item.hasChildren ? '' : ' is-leaf'}"
              data-pt-list-toggle="${item.id}"
              ${item.hasChildren ? '' : 'disabled'}
              aria-label="${item.isExpanded ? 'Recolher' : 'Expandir'}"
            >${toggleChar}</button>
            <button
              type="button"
              class="pt-list-name-btn"
              data-pt-list-dict-name="${escapeHtml(item.name)}"
              data-pt-list-dict-orig="${escapeHtml(item.originalName || '')}"
              data-pt-list-dict-id="${item.id}"
              title="Abrir ${escapeHtml(item.name)} no dicionário"
            >
              <span>${escapeHtml(item.name)}</span>
              ${partnerHint ? `<span class="pt-list-subtag">${escapeHtml(partnerHint)}</span>` : ''}
            </button>
            ${item.hasChildren ? `<span class="pt-list-badge">${item.childCount} filho(s)</span>` : ''}
            <button type="button" class="pt-mini-btn" data-pt-list-tree="${item.id}" title="Ver na árvore">Família</button>
          </div>
        `;
      }).join('');
    } else if (ctx && ctx.person) {
      rowsHtml = buildPersonListRowHtml(ctx.person, {
        rowClass: 'is-active',
        badgeText: 'Sem genealogia'
      });
    } else {
      rowsHtml = '<div class="pt-empty-card"><p>Digite um nome acima para pesquisar no banco de pessoas.</p></div>';
    }

    bodyEl.innerHTML = `
      <div class="pt-list-stage" id="pt-list-stage">
        <div class="pt-list-toolbar">
          <input
            type="search"
            class="pt-list-search"
            id="pt-list-search"
            placeholder="Pesquisar pessoa em português ou inglês..."
            value="${escapeHtml(state.searchQuery)}"
            autocomplete="off"
          />
          ${!q && hasFamilyGraph && hasTree ? `
            <button type="button" class="pt-mini-btn" id="pt-list-submode">
              ${activeListView === 'family' ? 'Ver Linhagem' : 'Ver Família'}
            </button>
          ` : ''}
          ${!q && activeListView === 'lineage' && hasTree ? `
            <button type="button" class="pt-mini-btn" id="pt-list-root">${state.showFullRoot ? 'Foco local' : 'Raiz completa'}</button>
            <button type="button" class="pt-mini-btn" id="pt-list-expand">+1 nível</button>
            <button type="button" class="pt-mini-btn" id="pt-list-collapse">Recolher</button>
          ` : ''}
        </div>
        <div style="font-size:11.5px;color:var(--text-muted,#6a7480);margin:0 2px 8px;">
          Toque no nome para abrir no dicionário • Use "Família" para abrir o diagrama
        </div>
        <div id="pt-list-rows">${rowsHtml}</div>
      </div>
    `;

    const searchInput = bodyEl.querySelector('#pt-list-search');
    let searchTimer = null;

    searchInput?.addEventListener('input', () => {
      state.searchQuery = searchInput.value || '';
      if (searchTimer) window.clearTimeout(searchTimer);

      const trimmed = state.searchQuery.trim();
      if (!trimmed) {
        state.searchResults = [];
        state.isSearchingGlobal = false;
        renderListMode();
        bodyEl.querySelector('#pt-list-search')?.focus();
        return;
      }

      state.isSearchingGlobal = true;
      searchTimer = window.setTimeout(async () => {
        const currentQ = state.searchQuery.trim();
        if (!currentQ) return;
        const hits = await searchPeople(currentQ, 80);
        if (state.searchQuery.trim() !== currentQ) return;
        state.searchResults = hits;
        state.isSearchingGlobal = false;
        renderListMode();
        const inp = bodyEl.querySelector('#pt-list-search');
        if (inp) {
          inp.focus();
          inp.setSelectionRange(inp.value.length, inp.value.length);
        }
      }, 180);
    });

    bodyEl.querySelector('#pt-list-submode')?.addEventListener('click', () => {
      state.listSubMode = activeListView === 'family' ? 'lineage' : 'family';
      renderListMode();
    });

    bodyEl.querySelector('#pt-list-root')?.addEventListener('click', () => {
      state.showFullRoot = !state.showFullRoot;
      state.displayRoot = getDisplayRootNode(state.context, state.showFullRoot);
      state.expandedIds = buildDefaultExpandedSet(state.context, state.displayRoot);
      updateHeader();
      renderListMode();
    });

    bodyEl.querySelector('#pt-list-expand')?.addEventListener('click', () => {
      if (!state.displayRoot) return;
      const currentVisible = buildFlatVisibleList(state.displayRoot, state.expandedIds);
      let projected = currentVisible.length;
      for (const item of currentVisible) {
        if (item.hasChildren && !item.isExpanded) {
          if (projected + item.childCount > MAX_BATCH_EXPAND_NODES) continue;
          state.expandedIds.add(item.id);
          projected += item.childCount;
        }
      }
      renderListMode();
    });

    bodyEl.querySelector('#pt-list-collapse')?.addEventListener('click', () => {
      if (!state.context || !state.displayRoot) return;
      state.expandedIds = buildDefaultExpandedSet(state.context, state.displayRoot);
      renderListMode();
    });

    bodyEl.querySelector('#pt-list-rows')?.addEventListener('click', (ev) => {
      const toggleBtn = ev.target.closest('[data-pt-list-toggle]');
      if (toggleBtn) {
        const pid = Number(toggleBtn.getAttribute('data-pt-list-toggle'));
        if (pid > 0) {
          if (state.expandedIds.has(pid)) state.expandedIds.delete(pid);
          else state.expandedIds.add(pid);
          renderListMode();
        }
        return;
      }

      const treeBtn = ev.target.closest('[data-pt-list-tree]');
      if (treeBtn) {
        const pid = Number(treeBtn.getAttribute('data-pt-list-tree'));
        if (pid > 0) {
          state.searchQuery = '';
          state.searchResults = [];
          state.viewMode = (state.context && state.context.familyGraph) ? 'family' : 'lineage';
          syncModeButtons();
          selectPerson(pid, { resetExpansion: true, pushHistory: true });
        }
        return;
      }

      const dictBtn = ev.target.closest('[data-pt-list-dict-name]');
      if (dictBtn) {
        const name = dictBtn.getAttribute('data-pt-list-dict-name') || '';
        const orig = dictBtn.getAttribute('data-pt-list-dict-orig') || '';
        const pid = Number(dictBtn.getAttribute('data-pt-list-dict-id')) || 0;
        openNameInDictionary(name, orig, pid);
      }
    });
  }

  function renderDetailSheet() {
    if (!detailSheetEl) return;
    const ctx = state.context;
    const p = ctx && ctx.person;

    if (!p) {
      detailSheetEl.innerHTML = '';
      detailSheetEl.classList.add('is-collapsed');
      return;
    }

    detailSheetEl.classList.toggle('is-collapsed', Boolean(state.detailCollapsed));

    const genderLabel = formatGenderLabel(p.gender);
    const birthYear = formatBiblicalYear(p.birthYear);
    const deathYear = formatBiblicalYear(p.deathYear);
    const lifeSpan = formatLifespanShort(p.birthYear, p.deathYear);
    const inlineMeta = [genderLabel, lifeSpan, `${ctx.parsedVerses.length} vers.`].filter(Boolean).join(' • ');

    const bioBits = [];
    if (genderLabel) bioBits.push(`<span><strong>Sexo:</strong> ${escapeHtml(genderLabel)}</span>`);
    if (p.disambig) bioBits.push(`<span><strong>Identificação:</strong> ${escapeHtml(p.disambig)}</span>`);
    if (birthYear || p.birthPlace) {
      const txt = [birthYear, p.birthPlace].filter(Boolean).join(' • ');
      bioBits.push(`<span><strong>Nascimento:</strong> ${escapeHtml(txt)}</span>`);
    }
    if (deathYear || p.deathPlace) {
      const txt = [deathYear, p.deathPlace].filter(Boolean).join(' • ');
      bioBits.push(`<span><strong>Morte:</strong> ${escapeHtml(txt)}</span>`);
    }

    const parentChips = [];
    if (ctx.fatherNode) {
      parentChips.push(
        `<button type="button" class="pt-rel-chip pt-rel-chip--parent" data-pt-jump-person="${ctx.fatherNode.id}">Pai: ${escapeHtml(ctx.fatherNode.name)}</button>`
      );
    }
    if (ctx.motherNode) {
      parentChips.push(
        `<button type="button" class="pt-rel-chip pt-rel-chip--parent" data-pt-jump-person="${ctx.motherNode.id}">Mãe: ${escapeHtml(ctx.motherNode.name)}</button>`
      );
    }
    if (!parentChips.length && ctx.parentNode) {
      parentChips.push(
        `<button type="button" class="pt-rel-chip pt-rel-chip--parent" data-pt-jump-person="${ctx.parentNode.id}">${escapeHtml(ctx.parentNode.name)}</button>`
      );
    }

    const parentsHtml = parentChips.length
      ? `
        <div>
          <div class="pt-detail-section-label">Pais</div>
          <div class="pt-chips-wrap">${parentChips.join('')}</div>
        </div>
      `
      : '';

    const partnerNodes = Array.isArray(ctx.partnerNodes) ? ctx.partnerNodes : [];
    const partnersHtml = partnerNodes.length
      ? `
        <div>
          <div class="pt-detail-section-label">Cônjuges / Parceiros (${partnerNodes.length})</div>
          <div class="pt-chips-wrap">
            ${partnerNodes.map((pt) => (
              `<button type="button" class="pt-rel-chip pt-rel-chip--spouse" data-pt-jump-person="${pt.id}">⚭ ${escapeHtml(pt.name)}</button>`
            )).join('')}
          </div>
        </div>
      `
      : '';

    const unions = Array.isArray(ctx.unions) ? ctx.unions : [];
    const hasGroupedUnions = unions.some((u) => Boolean(u.partner)) && ctx.childNodes.length > 0;
    let childrenHtml = '';

    if (hasGroupedUnions) {
      const unionBlocks = unions
        .filter((u) => Array.isArray(u.children) && u.children.length > 0)
        .map((u) => {
          const headHtml = u.partner
            ? (
              '<div class="pt-union-header">' +
                '<span>Com</span>' +
                `<button type="button" class="pt-rel-chip pt-rel-chip--spouse" data-pt-jump-person="${u.partner.id}">${escapeHtml(u.partner.name)}</button>` +
                `<span>(${u.children.length})</span>` +
              '</div>'
            )
            : `<div class="pt-union-header"><span>Outros filhos (${u.children.length})</span></div>`;
          return (
            '<div class="pt-union-group">' +
              headHtml +
              '<div class="pt-chips-wrap">' +
                u.children.map((c) => (
                  `<button type="button" class="pt-rel-chip" data-pt-jump-person="${c.id}">${escapeHtml(c.name)}</button>`
                )).join('') +
              '</div>' +
            '</div>'
          );
        }).join('');

      childrenHtml = `
        <div>
          <div class="pt-detail-section-label">Filhos por união (${ctx.childNodes.length})</div>
          ${unionBlocks}
        </div>
      `;
    } else if (ctx.childNodes.length) {
      childrenHtml = `
        <div>
          <div class="pt-detail-section-label">Filhos (${ctx.childNodes.length})</div>
          <div class="pt-chips-wrap">
            ${ctx.childNodes.map((c) => (
              `<button type="button" class="pt-rel-chip" data-pt-jump-person="${c.id}">${escapeHtml(c.name)}</button>`
            )).join('')}
          </div>
        </div>
      `;
    }

    const siblingsHtml = ctx.siblingNodes.length
      ? `
        <div>
          <div class="pt-detail-section-label">Irmãos (${ctx.siblingNodes.length})</div>
          <div class="pt-chips-wrap">
            ${ctx.siblingNodes.slice(0, 22).map((s) => {
              const kindTag = s.siblingKind === 'paternal'
                ? ' (pai)'
                : (s.siblingKind === 'maternal' ? ' (mãe)' : '');
              return `<button type="button" class="pt-rel-chip" data-pt-jump-person="${s.id}">${escapeHtml(s.name)}${escapeHtml(kindTag)}</button>`;
            }).join('')}
          </div>
        </div>
      `
      : '';

    const versesByBook = Array.isArray(ctx.versesByBook) ? ctx.versesByBook : [];
    const activeBookGroup = state.selectedVerseBook > 0
      ? versesByBook.find((g) => g.book === state.selectedVerseBook) || null
      : null;
    const filteredRefs = activeBookGroup ? activeBookGroup.refs : ctx.parsedVerses;

    const bookFilterHtml = versesByBook.length > 1
      ? `
        <div class="pt-book-bar">
          <button type="button" class="pt-book-chip${state.selectedVerseBook === 0 ? ' is-active' : ''}" data-pt-book-filter="0">
            Todos (${ctx.parsedVerses.length})
          </button>
          ${versesByBook.map((g) => (
            `<button type="button" class="pt-book-chip${state.selectedVerseBook === g.book ? ' is-active' : ''}" data-pt-book-filter="${g.book}">` +
              `${escapeHtml(g.abbr)} (${g.count})` +
            '</button>'
          )).join('')}
        </div>
      `
      : '';

    const maxVerses = state.showAllVerses ? filteredRefs.length : 24;
    const shownVerses = filteredRefs.slice(0, maxVerses);
    const remainingVerses = Math.max(0, filteredRefs.length - shownVerses.length);

    const versesHtml = ctx.parsedVerses.length
      ? `
        <div>
          <div class="pt-detail-section-label">Versículos (${ctx.parsedVerses.length})</div>
          ${bookFilterHtml}
          <div class="pt-chips-wrap">
            ${shownVerses.map((ref) => (
              `<button type="button" class="pt-ref-chip" data-pt-verse-ref="${escapeHtml(ref)}" data-pt-verse-book="${state.selectedVerseBook}">${escapeHtml(ref)}</button>`
            )).join('')}
            ${remainingVerses > 0 ? `<button type="button" class="pt-mini-btn" id="pt-more-verses">Mostrar todos (+${remainingVerses})</button>` : ''}
          </div>
        </div>
      `
      : '';

    const sourceFoot = ctx.sourceAttribution
      ? `<div style="font-size:11px;color:var(--text-muted,#76808c);margin-top:2px;">Fonte: ${escapeHtml(ctx.sourceAttribution)} • Cronologia tradicional</div>`
      : '';

    detailSheetEl.innerHTML = `
      <div class="pt-detail-head" id="pt-detail-toggle">
        <span class="pt-detail-name">${escapeHtml(p.name)}</span>
        <span class="pt-detail-meta-inline">${escapeHtml(inlineMeta)}</span>
        <button type="button" class="pt-mini-btn" id="pt-detail-open-dict" title="Abrir ${escapeHtml(p.name)} no dicionário">Dicionário</button>
        <span style="font-size:12px;opacity:0.7;">${state.detailCollapsed ? '▲' : '▼'}</span>
      </div>
      <div class="pt-detail-content">
        ${bioBits.length ? `<div class="pt-detail-grid">${bioBits.join('')}</div>` : ''}
        ${parentsHtml}
        ${partnersHtml}
        ${childrenHtml}
        ${siblingsHtml}
        ${versesHtml}
        ${sourceFoot}
      </div>
    `;

    detailSheetEl.querySelector('#pt-detail-open-dict')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      openNameInDictionary(p.name, p.originalName || '', p.id);
    });

    detailSheetEl.querySelector('#pt-detail-toggle')?.addEventListener('click', () => {
      state.detailCollapsed = !state.detailCollapsed;
      renderDetailSheet();
    });

    detailSheetEl.querySelector('#pt-more-verses')?.addEventListener('click', () => {
      state.showAllVerses = true;
      renderDetailSheet();
    });

    detailSheetEl.querySelectorAll('[data-pt-book-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedVerseBook = Number(btn.getAttribute('data-pt-book-filter')) || 0;
        state.showAllVerses = false;
        renderDetailSheet();
      });
    });

    detailSheetEl.querySelectorAll('[data-pt-jump-person]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = Number(btn.getAttribute('data-pt-jump-person'));
        if (pid > 0) {
          selectPerson(pid, { resetExpansion: true, pushHistory: true });
        }
      });
    });

    detailSheetEl.querySelectorAll('[data-pt-verse-ref]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rawRef = btn.getAttribute('data-pt-verse-ref') || '';
        const forcedBook = Number(btn.getAttribute('data-pt-verse-book')) || 0;
        const parsed = resolveRefNavigationTarget(rawRef, forcedBook);
        if (parsed) {
          closePeopleTreeModal();
          onNavigateBible(parsed);
        }
      });
    });
  }

  function renderBody({ autoFit = false } = {}) {
    if (state.viewMode === 'list') {
      renderListMode();
    } else if (state.viewMode === 'timeline') {
      renderTimelineMode();
    } else {
      renderDiagramMode({ autoFit });
    }
  }

  async function selectPerson(
    personId,
    { resetExpansion = true, pushHistory = false, keepCurrentTreeViewport = false } = {}
  ) {
    const pid = Number(personId) || 0;
    if (pid <= 0) {
      syncModeButtons();
      updateHeader();
      renderVerseBar();
      renderBody({ autoFit: false });
      renderDetailSheet();
      return;
    }

    if (pushHistory && state.activePersonId > 0 && state.activePersonId !== pid) {
      state.history.push(state.activePersonId);
      if (state.history.length > 30) state.history.shift();
    }

    const seq = ++state.loadSeq;
    const prevTreeId = state.context && state.context.treeRecord ? state.context.treeRecord.id : 0;

    try {
      const ctx = await getPersonLineageContext(pid);
      if (seq !== state.loadSeq || activeOverlay !== overlay) return;

      state.activePersonId = pid;
      state.context = ctx;
      state.showAllVerses = false;
      state.selectedVerseBook = 0;
      state.expandedFamilyChildIds = new Set();
      state.lineageSet = new Set(ctx && Array.isArray(ctx.pathIds) ? ctx.pathIds : [pid]);

      if (state.viewMode === 'family' && (!ctx || !ctx.familyGraph)) {
        state.viewMode = 'lineage';
      }

      const nextTreeId = ctx && ctx.treeRecord ? ctx.treeRecord.id : 0;
      const sameTree = Boolean(prevTreeId && nextTreeId && prevTreeId === nextTreeId);

      if (!sameTree || resetExpansion || !state.displayRoot) {
        state.displayRoot = getDisplayRootNode(ctx, state.showFullRoot);
        state.expandedIds = buildDefaultExpandedSet(ctx, state.displayRoot);
      } else {
        const pathIds = Array.isArray(ctx.pathIds) ? ctx.pathIds : [];
        let seenRoot = false;
        for (const id of pathIds) {
          if (state.displayRoot && id === state.displayRoot.id) seenRoot = true;
          if (seenRoot && id !== pid) {
            state.expandedIds.add(id);
          }
        }
      }

      if (!ctx || (!ctx.treeRecord && !ctx.familyGraph)) {
        state.detailCollapsed = false;
      }

      syncModeButtons();
      updateHeader();
      renderVerseBar();
      renderDetailSheet();
      renderBody({ autoFit: state.viewMode === 'family' ? true : (!keepCurrentTreeViewport || !sameTree) });
    } catch (err) {
      appLogger.error('PEOPLE_MODAL', `Erro ao abrir pessoa #${pid}`, err);
    }
  }

  renderVerseBar();
  if (state.activePersonId > 0) {
    await selectPerson(state.activePersonId, { resetExpansion: true, pushHistory: false });
  } else {
    syncModeButtons();
    updateHeader();
    renderBody({ autoFit: false });
    renderDetailSheet();
  }
}

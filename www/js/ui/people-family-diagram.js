import { formatBiblicalYear } from '../formats/people-service.js';

const FAM_COL_STEP = 186;
const FAM_ROW_STEP = 50;
const FAM_UNION_GAP = 22;
const FAM_GP_HALF_GAP = 25;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatLifespanShort(birthYear, deathYear) {
  const b = formatBiblicalYear(birthYear);
  const d = formatBiblicalYear(deathYear);
  if (b && d) {
    // Evita repetir "a.C." duas vezes quando ambos são a.C.
    if (b.endsWith('a.C.') && d.endsWith('a.C.')) {
      return `${b.replace(/\s*a\.C\.$/, '')}–${d}`;
    }
    return `${b}–${d}`;
  }
  if (b) return `n. ${b}`;
  if (d) return `m. ${d}`;
  return '';
}

function makeBezierPath(x1, y1, x2, y2) {
  const mx = (x1 + x2) / 2;
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${mx.toFixed(1)} ${y1.toFixed(1)}, ${mx.toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

/**
 * Monta o layout SVG do diagrama familiar completo (estilo Begat):
 * Avós -> Pai + Mãe (linha dourada) -> Pessoa em foco -> Cônjuges/Esposas (linha dourada)
 * -> Filhos agrupados por união -> Netos (expansíveis sob demanda).
 */
export function buildFamilyDiagramLayout(context, expandedChildIds = new Set()) {
  const graph = context && context.familyGraph;
  if (!graph || !graph.person) return null;

  const nodes = [];
  const links = [];
  const spouseLinks = [];
  const junctionDots = [];
  const byId = new Map();

  const focusPerson = graph.person;
  const father = graph.father || null;
  const mother = graph.mother || null;
  const grandparents = Array.isArray(graph.grandparents) ? graph.grandparents : [];
  const unions = Array.isArray(graph.unions) ? graph.unions : [];

  const paternalGps = grandparents.filter((g) => g.side === 'paternal');
  const maternalGps = grandparents.filter((g) => g.side === 'maternal');

  const hasGps = paternalGps.length > 0 || maternalGps.length > 0;
  const hasParents = Boolean(father || mother);
  const hasAnyPartner = unions.some((u) => Boolean(u && u.partner));

  // Coordenadas horizontais por geração
  let colCursor = 0;
  const xGrandparents = hasGps ? (colCursor++ * FAM_COL_STEP) : 0;
  const xParents = hasParents ? (colCursor++ * FAM_COL_STEP) : 0;
  const xFocus = colCursor++ * FAM_COL_STEP;
  const xPartner = hasAnyPartner ? (colCursor++ * FAM_COL_STEP) : xFocus;
  const xChild = colCursor++ * FAM_COL_STEP;
  const xGrandchild = colCursor * FAM_COL_STEP;

  const addNode = (item) => {
    nodes.push(item);
    if (!byId.has(item.id) || item.role === 'focus') {
      byId.set(item.id, item);
    }
    return item;
  };

  // 1. Posiciona uniões, parceiros, filhos e netos expandidos para calcular a altura total à direita
  let rowY = 0;
  const unionLayouts = [];

  for (let uIdx = 0; uIdx < unions.length; uIdx++) {
    const u = unions[uIdx];
    const children = Array.isArray(u.children) ? u.children : [];
    const startY = rowY;
    const childNodes = [];

    if (!children.length) {
      rowY += FAM_ROW_STEP;
    } else {
      for (const ch of children) {
        const gcs = Array.isArray(ch.grandchildren) ? ch.grandchildren : [];
        const isOpen = gcs.length > 0 && expandedChildIds.has(ch.id);

        if (!isOpen) {
          const cy = rowY;
          rowY += FAM_ROW_STEP;
          const childNode = addNode({
            key: `child-${uIdx}-${ch.id}`,
            id: ch.id,
            name: ch.name,
            originalName: ch.originalName || '',
            gender: ch.gender || '',
            sublabel: formatLifespanShort(ch.birthYear, ch.deathYear),
            role: 'child',
            x: xChild,
            y: cy,
            hasGrandchildren: gcs.length > 0,
            grandchildCount: gcs.length,
            isExpanded: false
          });
          childNodes.push(childNode);
        } else {
          const gcNodes = [];
          for (const gc of gcs) {
            const gcy = rowY;
            rowY += FAM_ROW_STEP;
            const gcNode = addNode({
              key: `gc-${ch.id}-${gc.id}`,
              id: gc.id,
              name: gc.name,
              originalName: gc.originalName || '',
              gender: gc.gender || '',
              sublabel: formatLifespanShort(gc.birthYear, gc.deathYear),
              role: 'grandchild',
              x: xGrandchild,
              y: gcy,
              hasGrandchildren: false,
              grandchildCount: 0,
              isExpanded: false
            });
            gcNodes.push(gcNode);
          }

          const cy = (gcNodes[0].y + gcNodes[gcNodes.length - 1].y) / 2;
          const childNode = addNode({
            key: `child-${uIdx}-${ch.id}`,
            id: ch.id,
            name: ch.name,
            originalName: ch.originalName || '',
            gender: ch.gender || '',
            sublabel: formatLifespanShort(ch.birthYear, ch.deathYear),
            role: 'child',
            x: xChild,
            y: cy,
            hasGrandchildren: true,
            grandchildCount: gcs.length,
            isExpanded: true
          });
          childNodes.push(childNode);

          for (const gcNode of gcNodes) {
            links.push({
              x1: childNode.x,
              y1: childNode.y,
              x2: gcNode.x,
              y2: gcNode.y,
              kind: 'normal'
            });
          }
        }
      }
    }

    const centerY = childNodes.length
      ? (childNodes[0].y + childNodes[childNodes.length - 1].y) / 2
      : startY;

    let partnerNode = null;
    if (u.partner) {
      partnerNode = addNode({
        key: `partner-${uIdx}-${u.partner.id}`,
        id: u.partner.id,
        name: u.partner.name,
        originalName: u.partner.originalName || '',
        gender: u.partner.gender || '',
        sublabel: formatLifespanShort(u.partner.birthYear, u.partner.deathYear),
        role: 'partner',
        x: xPartner,
        y: centerY,
        hasGrandchildren: false,
        grandchildCount: 0,
        isExpanded: false
      });
    }

    unionLayouts.push({ partnerNode, childNodes, centerY });
    rowY += FAM_UNION_GAP;
  }

  // 2. Centraliza a pessoa em foco verticalmente em relação às uniões/filhos
  const focusY = unionLayouts.length
    ? (unionLayouts[0].centerY + unionLayouts[unionLayouts.length - 1].centerY) / 2
    : 0;

  const focusNode = addNode({
    key: `focus-${focusPerson.id}`,
    id: focusPerson.id,
    name: focusPerson.name,
    originalName: focusPerson.originalName || '',
    gender: focusPerson.gender || '',
    sublabel: formatLifespanShort(focusPerson.birthYear, focusPerson.deathYear),
    role: 'focus',
    x: xFocus,
    y: focusY,
    hasGrandchildren: false,
    grandchildCount: 0,
    isExpanded: false
  });

  // Ligações da pessoa em foco para cada cônjuge (dourado) e para os filhos de cada união
  for (const ul of unionLayouts) {
    if (ul.partnerNode) {
      spouseLinks.push({
        x1: focusNode.x,
        y1: focusNode.y,
        x2: ul.partnerNode.x,
        y2: ul.partnerNode.y,
        curved: true
      });
      for (const chNode of ul.childNodes) {
        links.push({
          x1: ul.partnerNode.x,
          y1: ul.partnerNode.y,
          x2: chNode.x,
          y2: chNode.y,
          kind: 'normal'
        });
      }
    } else {
      for (const chNode of ul.childNodes) {
        links.push({
          x1: focusNode.x,
          y1: focusNode.y,
          x2: chNode.x,
          y2: chNode.y,
          kind: 'normal'
        });
      }
    }
  }

  // 3. Posiciona pai, mãe e avós à esquerda sem colisão vertical
  const parentHalfGap = hasGps ? 60 : 34;

  function placeGrandparentsFor(parentNode, gpList, sideTag) {
    if (!parentNode || !gpList.length) return;
    const sortedGps = gpList.slice().sort((a, b) => (a.role === 'father' ? -1 : 1));

    if (sortedGps.length === 1) {
      const gp = sortedGps[0];
      const gpNode = addNode({
        key: `gp-${sideTag}-${gp.id}`,
        id: gp.id,
        name: gp.name,
        originalName: gp.originalName || '',
        gender: gp.gender || '',
        sublabel: formatLifespanShort(gp.birthYear, gp.deathYear),
        role: 'grandparent',
        x: xGrandparents,
        y: parentNode.y,
        hasGrandchildren: false,
        grandchildCount: 0,
        isExpanded: false
      });
      links.push({
        x1: gpNode.x,
        y1: gpNode.y,
        x2: parentNode.x,
        y2: parentNode.y,
        kind: 'normal'
      });
      return;
    }

    const gpA = sortedGps[0];
    const gpB = sortedGps[1];
    const nodeA = addNode({
      key: `gp-${sideTag}-a-${gpA.id}`,
      id: gpA.id,
      name: gpA.name,
      originalName: gpA.originalName || '',
      gender: gpA.gender || '',
      sublabel: formatLifespanShort(gpA.birthYear, gpA.deathYear),
      role: 'grandparent',
      x: xGrandparents,
      y: parentNode.y - FAM_GP_HALF_GAP,
      hasGrandchildren: false,
      grandchildCount: 0,
      isExpanded: false
    });
    const nodeB = addNode({
      key: `gp-${sideTag}-b-${gpB.id}`,
      id: gpB.id,
      name: gpB.name,
      originalName: gpB.originalName || '',
      gender: gpB.gender || '',
      sublabel: formatLifespanShort(gpB.birthYear, gpB.deathYear),
      role: 'grandparent',
      x: xGrandparents,
      y: parentNode.y + FAM_GP_HALF_GAP,
      hasGrandchildren: false,
      grandchildCount: 0,
      isExpanded: false
    });

    spouseLinks.push({
      x1: nodeA.x,
      y1: nodeA.y,
      x2: nodeB.x,
      y2: nodeB.y,
      curved: false
    });
    junctionDots.push({ x: xGrandparents, y: parentNode.y });
    links.push({
      x1: xGrandparents,
      y1: parentNode.y,
      x2: parentNode.x,
      y2: parentNode.y,
      kind: 'normal'
    });
  }

  if (father && mother) {
    const fatherNode = addNode({
      key: `father-${father.id}`,
      id: father.id,
      name: father.name,
      originalName: father.originalName || '',
      gender: father.gender || 'M',
      sublabel: formatLifespanShort(father.birthYear, father.deathYear),
      role: 'parent',
      x: xParents,
      y: focusY - parentHalfGap,
      hasGrandchildren: false,
      grandchildCount: 0,
      isExpanded: false
    });

    const motherNode = addNode({
      key: `mother-${mother.id}`,
      id: mother.id,
      name: mother.name,
      originalName: mother.originalName || '',
      gender: mother.gender || 'F',
      sublabel: formatLifespanShort(mother.birthYear, mother.deathYear),
      role: 'parent',
      x: xParents,
      y: focusY + parentHalfGap,
      hasGrandchildren: false,
      grandchildCount: 0,
      isExpanded: false
    });

    // Linha dourada vertical unindo pai e mãe + linha vermelha da união até a pessoa em foco
    spouseLinks.push({
      x1: fatherNode.x,
      y1: fatherNode.y,
      x2: motherNode.x,
      y2: motherNode.y,
      curved: false
    });
    junctionDots.push({ x: xParents, y: focusY });
    links.push({
      x1: xParents,
      y1: focusY,
      x2: focusNode.x,
      y2: focusNode.y,
      kind: 'lineage'
    });

    placeGrandparentsFor(fatherNode, paternalGps, 'pat');
    placeGrandparentsFor(motherNode, maternalGps, 'mat');
  } else if (father || mother) {
    const sole = father || mother;
    const soleNode = addNode({
      key: `parent-${sole.id}`,
      id: sole.id,
      name: sole.name,
      originalName: sole.originalName || '',
      gender: sole.gender || (father ? 'M' : 'F'),
      sublabel: formatLifespanShort(sole.birthYear, sole.deathYear),
      role: 'parent',
      x: xParents,
      y: focusY,
      hasGrandchildren: false,
      grandchildCount: 0,
      isExpanded: false
    });

    links.push({
      x1: soleNode.x,
      y1: soleNode.y,
      x2: focusNode.x,
      y2: focusNode.y,
      kind: 'lineage'
    });

    placeGrandparentsFor(soleNode, father ? paternalGps : maternalGps, father ? 'pat' : 'mat');
  }

  // 4. Calcula a caixa delimitadora para auto-fit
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
    spouseLinks,
    junctionDots,
    byId,
    bounds: {
      minX: minX - 24,
      maxX: maxX + 168,
      minY: minY - 34,
      maxY: maxY + 38
    }
  };
}

/**
 * Converte o layout do diagrama familiar em marcação SVG pronta para o viewport.
 */
export function renderFamilyDiagramSvgContent(layout) {
  if (!layout) return { linksSvg: '', nodesSvg: '' };

  const labelHaloStyle = 'paint-order:stroke;stroke:var(--bg-main,#ffffff);stroke-width:4px;stroke-linejoin:round;';

  const normalLinksSvg = layout.links.map((lk) => {
    const d = makeBezierPath(lk.x1, lk.y1, lk.x2, lk.y2);
    const cls = lk.kind === 'lineage' ? 'pt-link pt-link--lineage' : 'pt-link';
    return `<path class="${cls}" d="${d}" />`;
  }).join('');

  const spouseLinksSvg = layout.spouseLinks.map((sl) => {
    if (sl.curved) {
      const d = makeBezierPath(sl.x1, sl.y1, sl.x2, sl.y2);
      return `<path class="pt-link--spouse" d="${d}" />`;
    }
    return `<line class="pt-link--spouse" x1="${sl.x1.toFixed(1)}" y1="${sl.y1.toFixed(1)}" x2="${sl.x2.toFixed(1)}" y2="${sl.y2.toFixed(1)}" />`;
  }).join('');

  const dotsSvg = layout.junctionDots.map((pt) => (
    `<circle class="pt-union-dot" cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="4" />`
  )).join('');

  const nodesSvg = layout.nodes.map((n) => {
    const isFocus = n.role === 'focus';
    const isPartner = n.role === 'partner';
    const isParent = n.role === 'parent';
    const isFemale = n.gender === 'F';

    let circleCls = 'pt-node-circle ';
    if (isFocus || isParent) {
      circleCls += 'pt-node-circle--lineage';
    } else if (isPartner) {
      circleCls += 'pt-node-circle--partner';
    } else if (n.hasGrandchildren && !n.isExpanded) {
      circleCls += isFemale ? 'pt-node-circle--female-collapsed' : 'pt-node-circle--collapsed';
    } else if (isFemale) {
      circleCls += 'pt-node-circle--female';
    } else {
      circleCls += 'pt-node-circle--open';
    }

    const labelCls = isFocus
      ? 'pt-node-label pt-node-label--lineage'
      : (isPartner ? 'pt-node-label pt-node-label--partner' : 'pt-node-label');

    const nameY = n.sublabel ? -5 : 0;
    const subSvg = n.sublabel
      ? `<text class="pt-node-sublabel" style="${labelHaloStyle}" x="13" y="10">${escapeHtml(n.sublabel)}</text>`
      : '';

    let expandPillSvg = '';
    if (n.hasGrandchildren) {
      const pillX = 13 + Math.min(n.name.length * 7.6, 122) + 14;
      const pillLabel = n.isExpanded ? '−' : `+${n.grandchildCount}`;
      const pillW = pillLabel.length > 2 ? 32 : 24;
      expandPillSvg = (
        `<g class="pt-node-expand-btn" data-pt-fam-toggle="${n.id}" transform="translate(${pillX.toFixed(1)}, ${nameY})">` +
          `<rect class="pt-node-expand-bg${n.isExpanded ? ' is-open' : ''}" x="-${(pillW / 2).toFixed(1)}" y="-9" width="${pillW}" height="18" rx="9" />` +
          `<text class="pt-node-expand-txt" x="0" y="0">${escapeHtml(pillLabel)}</text>` +
        '</g>'
      );
    }

    return (
      `<g class="pt-node" data-pt-fam-focus="${n.id}" transform="translate(${n.x.toFixed(1)}, ${n.y.toFixed(1)})">` +
        `<rect class="pt-node-hit" x="-14" y="-19" width="160" height="38" rx="8" />` +
        (isFocus ? '<circle class="pt-node-halo" r="10.8" cx="0" cy="0" />' : '') +
        `<circle class="${circleCls}" r="${isFocus ? '7.2' : '6.5'}" cx="0" cy="0" />` +
        `<text class="${labelCls}" style="${labelHaloStyle}" x="13" y="${nameY}">${escapeHtml(n.name)}</text>` +
        subSvg +
        expandPillSvg +
      '</g>'
    );
  }).join('');

  return {
    linksSvg: `${normalLinksSvg}${spouseLinksSvg}${dotsSvg}`,
    nodesSvg
  };
}

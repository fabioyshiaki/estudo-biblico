/**
 * Árvore sintática do painel do Texto Original (lote A25a): detecção
 * do trecho do versículo, poda da árvore e desenho dos nós, extraídos
 * de macula-verse-panel.js com corpos idênticos.
 * Entrada: nós da árvore e contexto do versículo. Saída: HTML/trecho.
 */

import { formatGlossByDisplayMode, getSyntaxDepthColor, translateSyntaxNodeTypePt, translateSyntaxRolePt } from '../formats/macula-pt-labels.js';
import { escapeHtml, formatSentenceSpanPt, parseNodeIdBcv } from './macula-panel-config.js';

export function detectSyntaxTreeVerseSpan(rootNode, book, chapter, verse) {
  if (!rootNode || typeof rootNode !== 'object') {
    return { isMultiVerse: false, label: '' };
  }

  let minScore = Infinity;
  let maxScore = -Infinity;
  let minPair = null;
  let maxPair = null;

  const consider = (c, v) => {
    const chNum = Number(c) || 0;
    const vNum = Number(v) || 0;
    if (chNum <= 0 || vNum <= 0) return;
    const score = chNum * 1000 + vNum;
    if (score < minScore) {
      minScore = score;
      minPair = [chNum, vNum];
    }
    if (score > maxScore) {
      maxScore = score;
      maxPair = [chNum, vNum];
    }
  };

  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node.span) && node.span.length >= 4) {
      consider(node.span[0], node.span[1]);
      consider(node.span[2], node.span[3]);
    }
    if (node.k === 'w' && node.id) {
      const coords = parseNodeIdBcv(node.id);
      if (coords && coords.book === book) {
        consider(coords.chapter, coords.verse);
      }
      return;
    }
    if (Array.isArray(node.ch)) {
      for (const ch of node.ch) visit(ch);
    }
  };

  visit(rootNode);

  if (!minPair || !maxPair) {
    return { isMultiVerse: false, label: '' };
  }

  const isMulti = minPair[0] !== maxPair[0] || minPair[1] !== maxPair[1]
    || minPair[0] !== chapter || minPair[1] !== verse;

  if (!isMulti) {
    return { isMultiVerse: false, label: '' };
  }

  return {
    isMultiVerse: true,
    startChapter: minPair[0],
    startVerse: minPair[1],
    endChapter: maxPair[0],
    endVerse: maxPair[1],
    label: formatSentenceSpanPt(book, minPair[0], minPair[1], maxPair[0], maxPair[1])
  };
}

export function pruneTreeToVerse(node, targetBook, targetChapter, targetVerse) {
  if (!node || typeof node !== 'object') return null;

  if (node.k === 'w') {
    const coords = parseNodeIdBcv(node.id);
    if (!coords) return node;
    return (coords.book === targetBook && coords.chapter === targetChapter && coords.verse === targetVerse)
      ? node
      : null;
  }

  const children = Array.isArray(node.ch) ? node.ch : [];
  const kept = [];
  for (const ch of children) {
    const pruned = pruneTreeToVerse(ch, targetBook, targetChapter, targetVerse);
    if (pruned) kept.push(pruned);
  }
  if (!kept.length) return null;
  return { ...node, ch: kept };
}

export function renderLowfatNodeHtml(node, depth = 0, ctx = null) {
  if (!node || typeof node !== 'object') return '';
  const pal = getSyntaxDepthColor(depth);

  if (node.k === 'w') {
    const surf = String(node.s || '').trim() || '(impl.)';
    const rolePt = node.r ? translateSyntaxRolePt(node.r) : '';
    const glossInfo = node.g ? formatGlossByDisplayMode(node.g) : null;
    const glossDisp = glossInfo ? glossInfo.combined : '';
    const coords = ctx && ctx.isMultiVerse ? parseNodeIdBcv(node.id) : null;
    const isOtherVerse = Boolean(
      coords && (coords.chapter !== ctx.chapter || coords.verse !== ctx.verse)
    );
    const isCurrentInMulti = Boolean(ctx && ctx.isMultiVerse && !isOtherVerse);
    const leafCls = [
      'mac-tree-leaf',
      isCurrentInMulti ? 'is-current-verse' : '',
      isOtherVerse ? 'is-other-verse' : ''
    ].filter(Boolean).join(' ');

    const vTag = isOtherVerse
      ? `<span class="mac-tree-vtag">${coords.chapter !== ctx.chapter ? `${coords.chapter}:${coords.verse}` : `v.${coords.verse}`}</span>`
      : '';

    return `
      <span class="${leafCls}" style="--d-col:${escapeHtml(pal.color)};">
        ${vTag}
        <strong>${escapeHtml(surf)}</strong>
        ${rolePt ? `<span style="font-size:10.5px;font-weight:800;color:${escapeHtml(pal.color)};">${escapeHtml(rolePt)}</span>` : ''}
        ${glossDisp ? `<span style="font-size:11.5px;color:var(--text-muted);">"${escapeHtml(glossDisp)}"</span>` : ''}
      </span>
    `;
  }

  const children = Array.isArray(node.ch) ? node.ch : [];
  if (!children.length) return '';

  if (node.k === 'v') {
    return `<div>${children.map((ch) => renderLowfatNodeHtml(ch, depth, ctx)).join('')}</div>`;
  }

  const clsPt = node.c ? translateSyntaxRolePt(node.c) : '';
  const rolePt = node.r ? translateSyntaxRolePt(node.r) : '';
  const typePt = node.t ? translateSyntaxNodeTypePt(node.t) : '';

  const uniqueLabels = [];
  if (clsPt) uniqueLabels.push(clsPt);
  if (rolePt && rolePt.toLowerCase() !== clsPt.toLowerCase()) {
    uniqueLabels.push(rolePt);
  }

  const isClause = String(node.c || '').toLowerCase() === 'cl'
    || String(node.c || '').toLowerCase() === 'clause'
    || String(node.ru || '').toLowerCase().includes('cl');

  const spanBadge = (depth === 0 && Array.isArray(node.span) && node.span.length >= 4 && ctx && ctx.book)
    ? `<span class="mac-tree-vtag" style="text-transform:none;">${escapeHtml(formatSentenceSpanPt(ctx.book, node.span[0], node.span[1], node.span[2], node.span[3]))}</span>`
    : '';

  const labelText = uniqueLabels.join(' • ') || (depth === 0 ? 'Período / Oração' : 'Sintagma');
  const innerHtml = children.map((ch) => renderLowfatNodeHtml(ch, depth + 1, ctx)).join('');

  return `
    <div class="mac-tree-node${isClause ? ' mac-tree-node--clause' : ''}" style="--d-col:${escapeHtml(pal.color)};--d-bg:${escapeHtml(pal.bg)};">
      <div class="mac-tree-lbl">
        <span class="mac-tree-depth-tag">N${depth + 1}</span>
        <span>${escapeHtml(labelText)}${typePt ? ` <span style="opacity:0.78;">(${escapeHtml(typePt)})</span>` : ''}</span>
        ${spanBadge}
      </div>
      <div>${innerHtml}</div>
    </div>
  `;
}

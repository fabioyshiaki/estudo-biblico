/**
 * Diferenças entre edições gregas do Texto Original (lote A25b):
 * tokenização e diff palavra por palavra (SBLGNT × Nestle 1904),
 * extraídos de macula-service.js com corpos idênticos.
 * Entrada: textos/tokens das edições. Saída: segmentos do diff.
 */

export const RE_STRIP_GREEK_PUNCT = /^[.,;·:!?()[\]{}«»"'—–-]+|[.,;·:!?()[\]{}«»"'—–-]+$/g;

export function tokenizeGreekForDiff(rawText) {
  const clean = String(rawText || '').trim();
  if (!clean) return [];
  const parts = clean.split(/\s+/).filter(Boolean);
  return parts.map((raw, idx) => {
    const strict = raw.normalize('NFC').replace(RE_STRIP_GREEK_PUNCT, '');
    const plain = strict
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/ς/g, 'σ');
    return { idx, raw, strict, plain: plain || raw.toLowerCase() };
  });
}

export function areSameWordMultiset(arrA, arrB) {
  if (arrA.length !== arrB.length || arrA.length < 2) return false;
  const counts = new Map();
  for (const t of arrA) {
    counts.set(t.plain, (counts.get(t.plain) || 0) + 1);
  }
  for (const t of arrB) {
    const cur = counts.get(t.plain) || 0;
    if (cur <= 0) return false;
    counts.set(t.plain, cur - 1);
  }
  return true;
}

export function isMinorSpellingVariantPair(wordA, wordB) {
  if (!wordA || !wordB) return false;
  const a = wordA.plain;
  const b = wordB.plain;
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 4) return false;
  if (Math.abs(a.length - b.length) > 1) return false;
  let diffs = 0;
  const len = Math.max(a.length, b.length);
  for (let i = 0, j = 0; i < a.length || j < b.length; ) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else {
      diffs++;
      if (diffs > 1) return false;
      if (a.length > b.length) i++;
      else if (b.length > a.length) j++;
      else {
        i++;
        j++;
      }
    }
  }
  return len >= 4 && diffs <= 1;
}

export function computeGreekEditionDiffSegments(sblgntText, n1904Text) {
  const sToks = tokenizeGreekForDiff(sblgntText);
  const nToks = tokenizeGreekForDiff(n1904Text);
  const m = sToks.length;
  const n = nToks.length;

  // Matriz LCS sobre forma normalizada (plain) para alinhamento fiel mesmo com acentos distintos
  const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    const sPlain = sToks[i].plain;
    for (let j = n - 1; j >= 0; j--) {
      if (sPlain === nToks[j].plain) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const ops = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (sToks[i].plain === nToks[j].plain) {
      ops.push({ kind: 'match', s: sToks[i], n: nToks[j] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ kind: 's_only', s: sToks[i] });
      i++;
    } else {
      ops.push({ kind: 'n_only', n: nToks[j] });
      j++;
    }
  }
  while (i < m) {
    ops.push({ kind: 's_only', s: sToks[i++] });
  }
  while (j < n) {
    ops.push({ kind: 'n_only', n: nToks[j++] });
  }

  const variants = [];
  const sblgntParts = [];
  const n1904Parts = [];

  let cursor = 0;
  while (cursor < ops.length) {
    const op = ops[cursor];
    if (op.kind === 'match') {
      const sameStrict = op.s.strict === op.n.strict;
      if (sameStrict) {
        sblgntParts.push({ text: op.s.raw, status: 'same', variantIdx: -1 });
        n1904Parts.push({ text: op.n.raw, status: 'same', variantIdx: -1 });
      } else {
        const vIdx = variants.length;
        variants.push({
          index: vIdx,
          type: 'orthography',
          badgePt: 'Grafia / Acentuação',
          badgeColor: '#0284c7',
          summaryPt: 'Mesma palavra grega com diferença de acentuação, espírito ou maiúscula entre SBLGNT e Nestle 1904.',
          sblgntText: op.s.raw,
          n1904Text: op.n.raw,
          sblgntWordIdx: op.s.idx,
          n1904WordIdx: op.n.idx
        });
        sblgntParts.push({ text: op.s.raw, status: 'orthography', variantIdx: vIdx });
        n1904Parts.push({ text: op.n.raw, status: 'orthography', variantIdx: vIdx });
      }
      cursor++;
      continue;
    }

    // Agrupa sequência contígua de divergências (s_only / n_only) em um único cartão de variante
    const sGroup = [];
    const nGroup = [];
    while (cursor < ops.length && ops[cursor].kind !== 'match') {
      if (ops[cursor].kind === 's_only') sGroup.push(ops[cursor].s);
      else if (ops[cursor].kind === 'n_only') nGroup.push(ops[cursor].n);
      cursor++;
    }

    const sStr = sGroup.map((t) => t.raw).join(' ');
    const nStr = nGroup.map((t) => t.raw).join(' ');
    const vIdx = variants.length;

    let type = 'substitution';
    let badgePt = 'Substituição';
    let badgeColor = '#d97706';
    let summaryPt = 'Diferença lexical entre SBLGNT e Nestle 1904 neste ponto.';
    let sStatus = 'changed';
    let nStatus = 'changed';

    if (sGroup.length > 0 && nGroup.length === 0) {
      type = 'sblgnt_only';
      badgePt = sGroup.length >= 6 ? 'Acréscimo / Trecho só no SBLGNT' : 'Só SBLGNT';
      badgeColor = '#2563eb';
      summaryPt = `Presente no SBLGNT (${sGroup.length} palavra${sGroup.length > 1 ? 's' : ''}) • Ausente no Nestle 1904.`;
      sStatus = 'added';
    } else if (nGroup.length > 0 && sGroup.length === 0) {
      type = 'n1904_only';
      badgePt = nGroup.length >= 6 ? 'Acréscimo / Trecho só no Nestle 1904' : 'Só Nestle 1904';
      badgeColor = '#0d9488';
      summaryPt = `Presente no Nestle 1904 (${nGroup.length} palavra${nGroup.length > 1 ? 's' : ''}) • Ausente no SBLGNT.`;
      nStatus = 'added';
    } else if (areSameWordMultiset(sGroup, nGroup)) {
      type = 'order';
      badgePt = 'Ordem das palavras';
      badgeColor = '#7c3aed';
      summaryPt = 'Mesmas palavras gregas dispostas em ordem diferente entre SBLGNT e Nestle 1904.';
    } else if (sGroup.length === 1 && nGroup.length === 1 && isMinorSpellingVariantPair(sGroup[0], nGroup[0])) {
      type = 'spelling';
      badgePt = 'Ortografia / Forma';
      badgeColor = '#0284c7';
      summaryPt = 'Variação ortográfica ou morfológica menor entre SBLGNT e Nestle 1904.';
      sStatus = 'orthography';
      nStatus = 'orthography';
    }

    variants.push({
      index: vIdx,
      type,
      badgePt,
      badgeColor,
      summaryPt,
      sblgntText: sStr,
      n1904Text: nStr,
      sblgntWordIdx: sGroup.length ? sGroup[0].idx : -1,
      n1904WordIdx: nGroup.length ? nGroup[0].idx : -1
    });

    for (const t of sGroup) {
      sblgntParts.push({ text: t.raw, status: sStatus, variantIdx: vIdx });
    }
    for (const t of nGroup) {
      n1904Parts.push({ text: t.raw, status: nStatus, variantIdx: vIdx });
    }
  }

  return {
    variants,
    substantiveCount: variants.filter((v) => v.type !== 'orthography').length,
    orthographyCount: variants.filter((v) => v.type === 'orthography').length,
    sblgntParts,
    n1904Parts
  };
}

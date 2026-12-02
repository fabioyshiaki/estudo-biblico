const RE_HEBREW = /[\u0590-\u05FF\u0700-\u074F]/;
const RE_ANCIENT = /[\u0590-\u05FF\u0700-\u074F\u0370-\u03FF\u1F00-\u1FFF]/;
const RE_SUP_FONT = /<sup\b[^>]*>\s*<font\b[^>]*>/i;
const RE_SUP_PLAIN_GLOSS = /<sup\b[^>]*>(?:(?!<\/sup>)[\s\S])*?[A-Za-z\u00C0-\u024F]{2,}(?:(?!<\/sup>)[\s\S])*?<\/sup>/i;
const RE_PUNCT_ONLY = /^[\u05BE\u05C0\u05C3׃־.,;:!?()[\]{}·•]+$/;
const RE_TIGHT_PUNCT = /^[.,;:!?·•)\]}]+$/;
const RE_GRAY_COLOR = /gray|grey|silver|brown|maroon|olive/i;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cleanText(str) {
  return String(str || '').replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
}

function pushUnique(arr, val) {
  if (val && !arr.includes(val)) arr.push(val);
}

function extractControlTokens(str) {
  const strongs = [];
  const morphs = [];
  const lemmas = [];
  const footnotes = [];
  const cleaned = String(str || '')
    .replace(/\u0001(\d+)\u0001/g, (tok) => {
      pushUnique(footnotes, tok);
      return ' ';
    })
    .replace(/\u0003(\d+)\u0003/g, (tok) => {
      pushUnique(strongs, tok);
      return ' ';
    })
    .replace(/\u0004(\d+)\u0004/g, (tok) => {
      pushUnique(morphs, tok);
      return ' ';
    })
    .replace(/\u0005(\d+)\u0005/g, (tok) => {
      pushUnique(lemmas, tok);
      return ' ';
    });

  return { cleaned: cleanText(cleaned), strongs, morphs, lemmas, footnotes };
}

export function isSupFontInterlinear(rawHtml) {
  const s = String(rawHtml || '');
  if (!RE_ANCIENT.test(s)) return false;
  if (RE_SUP_FONT.test(s)) return true;
  return RE_SUP_PLAIN_GLOSS.test(s);
}

function absorbTokens(item, ext) {
  for (const s of ext.strongs) pushUnique(item.strong, s);
  for (const m of ext.morphs) pushUnique(item.morph, m);
  for (const l of ext.lemmas) pushUnique(item.lemma, l);
  if (ext.footnotes) {
    for (const f of ext.footnotes) pushUnique(item.footnotes, f);
  }
}

function appendSupData(item, supEl, isPlainSupMode = false) {
  const fonts = Array.from(supEl.querySelectorAll('font'));

  if (fonts.length) {
    for (const fontEl of fonts) {
      const ext = extractControlTokens(fontEl.textContent);
      absorbTokens(item, ext);
      if (!ext.cleaned) continue;
      const color = String(fontEl.getAttribute('color') || '').trim();
      if (RE_GRAY_COLOR.test(color)) {
        item.translit.push(ext.cleaned);
      } else {
        item.gloss.push(ext.cleaned);
      }
    }
    return;
  }

  const ext = extractControlTokens(supEl.textContent);
  absorbTokens(item, ext);
  if (!ext.cleaned) return;

  if (isPlainSupMode) {
    item.gloss.push(ext.cleaned);
    return;
  }

  if (!item.translit.length) {
    item.translit.push(ext.cleaned);
  } else {
    item.gloss.push(ext.cleaned);
  }
}

export function formatSupFontInterlinear(rawHtml, verseNum = null, options = {}) {
  if (typeof DOMParser === 'undefined') return '';

  const showStrongs = options.showStrongs !== undefined ? Boolean(options.showStrongs) : true;
  const showMorph = options.showMorph !== undefined ? Boolean(options.showMorph) : true;
  const showLemma = options.showLemma !== false;
  const showTranslit = options.showTranslit !== false;
  const showGloss = options.showGloss !== false;
  const showFootnotes = options.showFootnotes !== false;
  const isPlainSupMode = !RE_SUP_FONT.test(String(rawHtml || ''));

  const doc = new DOMParser().parseFromString(`<div>${rawHtml}</div>`, 'text/html');
  const root = doc.body && doc.body.firstElementChild;
  if (!root) return '';

  const items = [];
  let current = null;

  const createItem = (origText) => ({
    orig: origText,
    strong: [],
    morph: [],
    lemma: [],
    footnotes: [],
    translit: [],
    gloss: []
  });

  const consumePlainSupTextNode = (rawText) => {
    const tokenRe = /(\u0001\d+\u0001|\u0003\d+\u0003|\u0004\d+\u0004|\u0005\d+\u0005|[^\s\u0001\u0003\u0004\u0005]+)/g;
    let m;

    while ((m = tokenRe.exec(rawText)) !== null) {
      const tok = m[1];
      if (!tok) continue;

      if (tok.startsWith('\u0003')) {
        if (!current) {
          current = createItem('');
          items.push(current);
        }
        pushUnique(current.strong, tok);
        continue;
      }

      if (tok.startsWith('\u0004')) {
        if (!current) {
          current = createItem('');
          items.push(current);
        }
        pushUnique(current.morph, tok);
        continue;
      }

      if (tok.startsWith('\u0005')) {
        if (!current) {
          current = createItem('');
          items.push(current);
        }
        pushUnique(current.lemma, tok);
        continue;
      }

      if (tok.startsWith('\u0001')) {
        if (!current) {
          current = createItem('');
          items.push(current);
        }
        pushUnique(current.footnotes, tok);
        continue;
      }

      if (RE_PUNCT_ONLY.test(tok) && current) {
        current.orig = RE_TIGHT_PUNCT.test(tok)
          ? `${current.orig}${tok}`
          : `${current.orig} ${tok}`.trim();
        continue;
      }

      current = createItem(tok);
      items.push(current);
    }
  };

  for (const node of Array.from(root.childNodes)) {
    if (node.nodeType === 3) {
      if (isPlainSupMode) {
        consumePlainSupTextNode(node.textContent || '');
        continue;
      }

      const ext = extractControlTokens(node.textContent);
      if (
        !ext.cleaned &&
        !ext.strongs.length &&
        !ext.morphs.length &&
        !ext.lemmas.length &&
        !ext.footnotes.length
      ) {
        continue;
      }

      if (!ext.cleaned && current) {
        absorbTokens(current, ext);
        continue;
      }

      if (
        current &&
        !current.strong.length &&
        !current.morph.length &&
        !current.translit.length &&
        !current.gloss.length &&
        RE_PUNCT_ONLY.test(ext.cleaned)
      ) {
        current.orig = `${current.orig} ${ext.cleaned}`.trim();
        absorbTokens(current, ext);
        continue;
      }

      current = createItem(ext.cleaned);
      absorbTokens(current, ext);
      items.push(current);
      continue;
    }

    if (node.nodeType !== 1) continue;
    const tag = node.tagName;

    if (tag === 'SUP') {
      if (!current) {
        current = createItem('');
        items.push(current);
      }
      appendSupData(current, node, isPlainSupMode);
      continue;
    }

    if (tag === 'FONT' && current) {
      appendSupData(current, node, isPlainSupMode);
      continue;
    }

    if (isPlainSupMode) {
      consumePlainSupTextNode(node.textContent || '');
      continue;
    }

    const ext = extractControlTokens(node.textContent);
    if (
      !ext.cleaned &&
      !ext.strongs.length &&
      !ext.morphs.length &&
      !ext.lemmas.length &&
      !ext.footnotes.length
    ) {
      continue;
    }
    current = createItem(ext.cleaned);
    absorbTokens(current, ext);
    items.push(current);
  }

  const validItems = items.filter(
    (it) =>
      it.orig ||
      it.strong.length ||
      it.morph.length ||
      it.lemma.length ||
      it.translit.length ||
      it.gloss.length
  );
  if (!validItems.length) return '';

  const isRtl = validItems.some((it) => RE_HEBREW.test(it.orig));
  const stacks = [];

  if (verseNum) {
    stacks.push(`<span class="il-vnum">${verseNum}</span>`);
  }

  for (const it of validItems) {
    const lines = [];
    const origDir = RE_HEBREW.test(it.orig) ? ' dir="rtl"' : '';
    const fnHtml = showFootnotes && it.footnotes.length ? it.footnotes.join('') : '';
    lines.push(
      it.orig
        ? `<span class="il-orig"${origDir}>${escapeHtml(it.orig)}${fnHtml}</span>`
        : `<span class="il-orig il-orig-empty">&middot;${fnHtml}</span>`
    );

    const morphList = showMorph ? it.morph : [];
    const strongList = showStrongs ? it.strong : [];
    const lemmaList = showLemma ? it.lemma : [];
    const translitList = showTranslit ? it.translit.filter(Boolean) : [];
    const glossList = showGloss ? it.gloss.filter(Boolean) : [];

    if (morphList.length) {
      lines.push(`<span class="il-morph-line" dir="ltr">${morphList.join(' ')}</span>`);
    }

    if (strongList.length) {
      lines.push(`<span class="il-strong-line" dir="ltr">${strongList.join('')}</span>`);
    }

    if (lemmaList.length) {
      lines.push(`<span class="il-lemma-line">${lemmaList.join(' ')}</span>`);
    }

    if (translitList.length) {
      lines.push(`<span class="il-translit" dir="ltr">${escapeHtml(translitList.join(' '))}</span>`);
    }

    if (glossList.length) {
      lines.push(`<span class="il-gloss-ctx" dir="ltr">${escapeHtml(glossList.join(' '))}</span>`);
    }

    const extraCount =
      (morphList.length ? 1 : 0) +
      (strongList.length ? 1 : 0) +
      (lemmaList.length ? 1 : 0) +
      (translitList.length ? 1 : 0) +
      (glossList.length ? 1 : 0);

    const boxCls = extraCount >= 2 ? 'is-boxed' : (extraCount === 1 ? 'is-unboxed' : 'is-plain');
    stacks.push(`<span class="il-stack il-sup-stack ${boxCls}">${lines.join('')}</span>`);
  }

  return (
    '<div class="il-block il-q-block">' +
      `<div class="il-flow il-q-flow il-sup-flow" dir="${isRtl ? 'rtl' : 'ltr'}">${stacks.join('')}</div>` +
    '</div>'
  );
}

// FIM interlinear-sup.js

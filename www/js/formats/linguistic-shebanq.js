const RE_HEBREW = /[\u0590-\u05FF\u0700-\u074F\uFB1D-\uFB4F]/;
const RE_SHEBANQ = /\u300C(?:\s*\u300E[^\u300E\u300F]*\u300F)?\s*<w>[\s\S]*?<w>[\s\S]*?\u300D/i;
const RE_INTERLINEAR_OGNT = /\u300C[\s\S]*?<Mn(?:\s+[^>]*)?>[\s\S]*?<\/Mn>[\s\S]*?(?:<Lx(?:\s+[^>]*)?>|<Es(?:\s+[^>]*)?>|<IT(?:\s+[^>]*)?>|<LN(?:\s+[^>]*)?>|<GN(?:\s+[^>]*)?>)[\s\S]*?\u300D/i;
const RE_INTERLINEAR_MN = /\u300C\s*<Mn(?:\s+[^>]*)?>[\s\S]*?<\/Mn>[\s\S]*?\u300D/i;
const RE_INTERLINEAR_SYRIAC = /\u300C[\s\S]*?<A>[\s\S]*?<\/A>[\s\S]*?(?:<HE>|<EN>|<LE>|<TR>|<W[GH]\d)[\s\S]*?\u300D/i;
const RE_INTERLINEAR_UW = /\u300C[\s\S]*?<(G|H)(?:\s+[^>]*)?>[\s\S]*?<\/\1>[\s\S]*?(?:<X(?:\s+[^>]*)?>|<Wn(?:\s+[^>]*)?>|<W[GH]\d|<WT)[\s\S]*?\u300D/i;
const RE_INTERLINEAR_VIMS = /\u300C[\s\S]*?<wt>[\s\S]*?(?:<X>|<E1>|<E2>)[\s\S]*?\u300D/i;
const RE_INTERLINEAR_TORTOISE = /\u3014[\s\S]*?<Mn(?:\s+[^>]*)?>[\s\S]*?<\/Mn>[\s\S]*?\u3015/i;
const RE_RECORD = /\u300C([\s\S]*?)\u300D/g;
const RE_OGNT_RECORD = /\u300C([\s\S]*?)\u300D(?:\s*[＊*]?\s*<Vr(?:\s+[^>]*)?>([\s\S]*?)<\/?vr>)?/gi;
const RE_TORTOISE_RECORD = /\u3014([\s\S]*?)\u3015/g;
const RE_TOKEN_OR_VARIANT = /<V(\d+)>([\s\S]*?)(?:<\/V\1>|<\/v\1>|<v\1>)(?:\s*<NB\d*>([\s\S]*?)(?:<\/NB\d*>|<\/Nb\d*>|<Nb\d*>|<nb\d*>))?|\u300C([\s\S]*?)\u300D/g;
const RE_BRACKET_MARKER = /^<([^<>]+)>$/;
const RE_BHSE_LEX = /<(S1H|S2H|BDB|TWOT|GES)\.?([^<>]+)>/gi;
const RE_STRONG_TAG = /<W([GH])(\d+[a-z]?)>/gi;
const RE_MORPH_TAG = /<WT([^<>]+)>/gi;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cleanText(str) {
  return String(str || '')
    .replace(/¶/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeDisplayOptions(options = {}) {
  return {
    showStrongs: options.showStrongs !== undefined ? Boolean(options.showStrongs) : true,
    showMorph: options.showMorph !== undefined ? Boolean(options.showMorph) : true,
    showLemma: options.showLemma !== false,
    showTranslit: options.showTranslit !== false,
    showGloss: options.showGloss !== false,
    showLexCodes: options.showLexCodes !== false,
    showFootnotes: options.showFootnotes !== false
  };
}

function extractTagContent(str, tagName) {
  const re = new RegExp(`<${tagName}(?:\\s+[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = re.exec(String(str || ''));
  if (!m) return '';
  return cleanText(String(m[1] || '').replace(/<[^>]*>/g, ''));
}

function extractExactTagContent(str, tagName) {
  const re = new RegExp(`<${tagName}>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = re.exec(String(str || ''));
  if (!m) return '';
  return cleanText(String(m[1] || '').replace(/<[^>]*>/g, ''));
}

function extractAllTagContents(str, tagName) {
  const re = new RegExp(`<${tagName}(?:\\s+[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'gi');
  const out = [];
  let m;
  while ((m = re.exec(String(str || ''))) !== null) {
    const txt = cleanText(String(m[1] || '').replace(/<[^>]*>/g, ''));
    if (txt) out.push(txt);
  }
  return out;
}

function extractFlexTagContent(str, tagName) {
  const upper = tagName.toUpperCase();
  const lower = tagName.toLowerCase();
  const re = new RegExp(
    `<(?:${tagName}|${upper})(?:\\s+[^>]*)?>([\\s\\S]*?)(?:<\\/(?:${tagName}|${upper}|${lower})>|<${lower}>)`
  );
  const m = re.exec(String(str || ''));
  if (!m) return '';
  return cleanText(String(m[1] || '').replace(/<[^>]*>/g, ''));
}

function formatVariantNotePlain(vrRaw) {
  return String(vrRaw || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:p|div)[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function isShebanqBhsText(str) {
  const s = String(str || '');
  return (
    RE_SHEBANQ.test(s) ||
    RE_INTERLINEAR_OGNT.test(s) ||
    RE_INTERLINEAR_MN.test(s) ||
    RE_INTERLINEAR_SYRIAC.test(s) ||
    RE_INTERLINEAR_UW.test(s) ||
    RE_INTERLINEAR_VIMS.test(s) ||
    RE_INTERLINEAR_TORTOISE.test(s)
  );
}

function parseFreqAndLex(rawField) {
  const txt = cleanText(rawField);
  if (!txt) return { freq: '', consLex: '' };

  const [leftPart, rightPart] = txt.split(/[\uFF5C|]/);
  const freq = cleanText(leftPart || '').replace(/\uFF0F/g, '/');
  const consLex = cleanText(rightPart || '');
  return { freq, consLex };
}

function pushUnique(arr, val) {
  if (val && !arr.includes(val)) arr.push(val);
}

function parseBhseLexicals(rawLexField) {
  const strongs = [];
  const bdbs = [];
  const twots = [];
  const ges = [];
  const str = String(rawLexField || '');

  RE_BHSE_LEX.lastIndex = 0;
  let match;
  while ((match = RE_BHSE_LEX.exec(str)) !== null) {
    const tag = match[1].toUpperCase();
    const val = cleanText(match[2]);
    if (!val) continue;

    if ((tag === 'S1H' || tag === 'S2H') && /^\d+[a-z]?$/i.test(val)) {
      pushUnique(strongs, `H${val}`);
    } else if (tag === 'BDB') {
      pushUnique(bdbs, val);
    } else if (tag === 'TWOT') {
      pushUnique(twots, val);
    } else if (tag === 'GES' && /^\d+[a-z]?$/i.test(val)) {
      pushUnique(ges, `GES${val}`);
    }
  }

  return { strongs, bdbs, twots, ges };
}

function parseInterlinearSyriacRecord(inner) {
  const surface = extractExactTagContent(inner, 'A');
  const hebrewEquiv = extractTagContent(inner, 'HE');
  const gloss =
    extractTagContent(inner, 'EN') ||
    extractTagContent(inner, 'PT') ||
    extractTagContent(inner, 'ES');
  const lemma = extractTagContent(inner, 'LE');
  const translit = extractTagContent(inner, 'TR');

  const strongs = [];
  RE_STRONG_TAG.lastIndex = 0;
  let sm;
  while ((sm = RE_STRONG_TAG.exec(inner)) !== null) {
    const code = `${sm[1].toUpperCase()}${sm[2]}`;
    if (code !== 'H0' && code !== 'G0') pushUnique(strongs, code);
  }

  const morphs = [];
  RE_MORPH_TAG.lastIndex = 0;
  let mm;
  while ((mm = RE_MORPH_TAG.exec(inner)) !== null) {
    const cleanMorph = cleanText(String(mm[1] || '').replace(/\s+l="[^"]*"/gi, ''));
    if (cleanMorph) pushUnique(morphs, cleanMorph);
  }

  if (!surface && !hebrewEquiv && !lemma && !translit && !gloss) return null;

  return {
    mode: 'interlinear_syriac',
    wordId: '',
    wordNum: '',
    twCat: '',
    variantLevel: 0,
    variantStart: false,
    variantEnd: false,
    variantSigla: '',
    surfaceDisplay: surface || lemma || hebrewEquiv,
    hebrewEquiv,
    strongs,
    morphs,
    translit,
    phonetic: '',
    lemmaTranslit: '',
    hgkList: [],
    lnList: [],
    gloss,
    enGloss: '',
    detailFnToken: '',
    variantFnToken: '',
    lemma,
    consLex: '',
    extra: '',
    freq: '',
    sheCode: '',
    bdbs: [],
    twots: [],
    ges: [],
    endsWord: true
  };
}

function parseInterlinearOgntRecord(inner, variantRaw, ctx) {
  const surface = extractTagContent(inner, 'Mn');
  const puncts = extractAllTagContents(inner, 'pm').join('');
  const translit = extractTagContent(inner, 'Tr');
  const wordNum = extractTagContent(inner, 'Wn');
  const koine = extractTagContent(inner, 'Ko');
  const phonetic = extractTagContent(inner, 'TF');
  const lemma = extractTagContent(inner, 'Lx');
  const esGloss = extractTagContent(inner, 'Es') || extractTagContent(inner, 'Pt');
  const itGloss = extractTagContent(inner, 'IT');
  const ltGloss = extractTagContent(inner, 'LT');
  const stGloss = extractTagContent(inner, 'ST');
  const ntGloss = extractTagContent(inner, 'Nt');
  const mouGloss = extractTagContent(inner, 'Mou');
  const thGloss = extractTagContent(inner, 'Th');
  const ogGloss = extractTagContent(inner, 'Og');

  const lnRaw = extractTagContent(inner, 'LN');
  const lnList = lnRaw
    ? lnRaw.split(/[,，;]+/).map(cleanText).filter(Boolean)
    : [];

  const gnRaw = extractTagContent(inner, 'GN');
  const gnList = [];
  if (gnRaw) {
    pushUnique(gnList, /^GK/i.test(gnRaw) ? gnRaw.toUpperCase() : `GK${gnRaw}`);
  }

  const strongs = [];
  RE_STRONG_TAG.lastIndex = 0;
  let sm;
  while ((sm = RE_STRONG_TAG.exec(inner)) !== null) {
    const code = `${sm[1].toUpperCase()}${sm[2]}`;
    if (code !== 'H0' && code !== 'G0') pushUnique(strongs, code);
  }

  const morphs = [];
  RE_MORPH_TAG.lastIndex = 0;
  let mm;
  while ((mm = RE_MORPH_TAG.exec(inner)) !== null) {
    const cleanMorph = cleanText(String(mm[1] || '').replace(/\s+l="[^"]*"/gi, ''));
    if (cleanMorph) pushUnique(morphs, cleanMorph);
  }

  if (!surface && !lemma && !translit && !esGloss && !itGloss) return null;

  const surfaceDisplay = `${surface}${puncts}`.trim() || lemma;
  let detailFnToken = '';
  let variantFnToken = '';

  const hasExtras = Boolean(
    koine || ltGloss || stGloss || ntGloss || mouGloss || thGloss || ogGloss
  );

  if (hasExtras && ctx && ctx.footnotes && ctx.footnoteLabels) {
    const lines = [];
    const titleParts = [surfaceDisplay, translit ? `(${translit})` : ''].filter(Boolean);
    if (titleParts.length) lines.push(titleParts.join(' '));
    if (koine) lines.push(`Koiné: ${koine}`);
    const lexMeta = [
      lemma ? `Lema: ${lemma}` : '',
      strongs.length ? strongs.join(', ') : '',
      morphs.length ? morphs.join(', ') : ''
    ].filter(Boolean);
    if (lexMeta.length) lines.push(lexMeta.join(' · '));
    const domainMeta = [
      lnList.length ? `Louw-Nida: ${lnList.join(', ')}` : '',
      gnList.length ? gnList.join(', ') : ''
    ].filter(Boolean);
    if (domainMeta.length) lines.push(domainMeta.join(' · '));
    if (esGloss) lines.push(`Español: ${esGloss}`);
    if (itGloss) lines.push(`Interlinear (IT): ${itGloss}`);
    if (ltGloss && ltGloss !== itGloss) lines.push(`Literal (LT): ${ltGloss}`);
    if (stGloss) lines.push(`Standard (ST): ${stGloss}`);
    if (ntGloss && ntGloss !== stGloss) lines.push(`Natural (NT): ${ntGloss}`);
    const dictMeta = [
      mouGloss ? `Mounce: ${mouGloss}` : '',
      thGloss ? `Thayer: ${thGloss}` : '',
      ogGloss ? `OGNT: ${ogGloss}` : ''
    ].filter(Boolean);
    if (dictMeta.length) lines.push(dictMeta.join(' · '));

    const idx = ctx.footnotes.length;
    ctx.footnotes.push(lines.join('\n'));
    ctx.footnoteLabels.push('+');
    detailFnToken = `\u0001${idx}\u0001`;
  }

  if (variantRaw && ctx && ctx.footnotes && ctx.footnoteLabels) {
    const cleanVr = formatVariantNotePlain(variantRaw);
    if (cleanVr) {
      const idx = ctx.footnotes.length;
      ctx.footnotes.push(cleanVr);
      ctx.footnoteLabels.push('Var');
      variantFnToken = `\u0001${idx}\u0001`;
    }
  }

  return {
    mode: 'interlinear_ognt',
    wordId: wordNum,
    wordNum,
    twCat: '',
    variantLevel: 0,
    variantStart: false,
    variantEnd: false,
    variantSigla: '',
    surfaceDisplay,
    hebrewEquiv: '',
    strongs,
    morphs,
    translit,
    phonetic,
    lemmaTranslit: '',
    hgkList: gnList,
    lnList,
    gloss: esGloss,
    enGloss: itGloss || ltGloss || ntGloss || ogGloss,
    detailFnToken,
    variantFnToken,
    lemma,
    consLex: '',
    extra: '',
    freq: '',
    sheCode: '',
    bdbs: [],
    twots: [],
    ges: [],
    endsWord: true
  };
}

function parseInterlinearMnRecord(inner) {
  const surface = extractTagContent(inner, 'Mn');
  const translit = extractTagContent(inner, 'Th');
  const phonetic = extractTagContent(inner, 'Le');
  const gloss = extractTagContent(inner, 'Pt');

  const haRaw = extractTagContent(inner, 'Ha');
  const gaRaw = extractTagContent(inner, 'Ga');
  const hgkList = [];
  if (haRaw) pushUnique(hgkList, /^HGK/i.test(haRaw) ? haRaw.toUpperCase() : `HGK${haRaw}`);
  if (gaRaw) pushUnique(hgkList, /^GGK/i.test(gaRaw) ? gaRaw.toUpperCase() : `GGK${gaRaw}`);

  const strongs = [];
  RE_STRONG_TAG.lastIndex = 0;
  let sm;
  while ((sm = RE_STRONG_TAG.exec(inner)) !== null) {
    const code = `${sm[1].toUpperCase()}${sm[2]}`;
    if (code !== 'H0' && code !== 'G0') pushUnique(strongs, code);
  }

  const morphs = [];
  let lemma = '';
  RE_MORPH_TAG.lastIndex = 0;
  let mm;
  while ((mm = RE_MORPH_TAG.exec(inner)) !== null) {
    const rawMorph = String(mm[1] || '');
    const lemmaMatch = /\bl="([^"]+)"/i.exec(rawMorph);
    if (lemmaMatch && !lemma) {
      lemma = cleanText(lemmaMatch[1]);
    }
    const cleanMorph = cleanText(rawMorph.replace(/\s+l="[^"]*"/gi, ''));
    if (cleanMorph) pushUnique(morphs, cleanMorph);
  }

  if (!surface && !gloss && !translit) return null;

  return {
    mode: 'interlinear_mn',
    wordId: '',
    wordNum: '',
    twCat: '',
    variantLevel: 0,
    variantStart: false,
    variantEnd: false,
    variantSigla: '',
    surfaceDisplay: surface,
    hebrewEquiv: '',
    strongs,
    morphs,
    translit,
    phonetic,
    lemmaTranslit: '',
    hgkList,
    lnList: [],
    gloss,
    enGloss: '',
    detailFnToken: '',
    variantFnToken: '',
    lemma,
    consLex: '',
    extra: '',
    freq: '',
    sheCode: '',
    bdbs: [],
    twots: [],
    ges: [],
    endsWord: true
  };
}

function parseInterlinearTortoiseRecord(inner) {
  const surface = extractTagContent(inner, 'Mn') || extractTagContent(inner, 'G') || extractTagContent(inner, 'H');
  const translit = extractTagContent(inner, 'Tr');
  const wordNum = extractTagContent(inner, 'WN');
  const phonetic = extractTagContent(inner, 'TF');
  const lemma = extractTagContent(inner, 'Le');
  const lemmaTranslit = extractTagContent(inner, 'Lt');
  const gloss =
    extractTagContent(inner, 'Esp') ||
    extractTagContent(inner, 'Pt') ||
    extractTagContent(inner, 'En');

  const strongs = [];
  RE_STRONG_TAG.lastIndex = 0;
  let sm;
  while ((sm = RE_STRONG_TAG.exec(inner)) !== null) {
    const code = `${sm[1].toUpperCase()}${sm[2]}`;
    if (code !== 'H0' && code !== 'G0') pushUnique(strongs, code);
  }

  const morphs = [];
  RE_MORPH_TAG.lastIndex = 0;
  let mm;
  while ((mm = RE_MORPH_TAG.exec(inner)) !== null) {
    const cleanMorph = cleanText(String(mm[1] || '').replace(/\s+l="[^"]*"/gi, ''));
    if (cleanMorph) pushUnique(morphs, cleanMorph);
  }

  if (!surface && !lemma && !translit && !gloss) return null;

  return {
    mode: 'interlinear_tortoise',
    wordId: wordNum,
    wordNum,
    twCat: '',
    variantLevel: 0,
    variantStart: false,
    variantEnd: false,
    variantSigla: '',
    surfaceDisplay: surface || lemma,
    hebrewEquiv: '',
    strongs,
    morphs,
    translit,
    phonetic,
    lemmaTranslit,
    hgkList: [],
    lnList: [],
    gloss,
    enGloss: '',
    detailFnToken: '',
    variantFnToken: '',
    lemma,
    consLex: '',
    extra: '',
    freq: '',
    sheCode: '',
    bdbs: [],
    twots: [],
    ges: [],
    endsWord: true
  };
}

function parseInterlinearUwRecord(inner) {
  const surface = extractTagContent(inner, 'G') || extractTagContent(inner, 'H');
  const punctBefore = extractTagContent(inner, 'PB');
  const punctAfter = extractTagContent(inner, 'PF');
  const translit = extractTagContent(inner, 'T');
  const wordNum = extractTagContent(inner, 'Wn');
  const lemma = extractTagContent(inner, 'X');
  const gloss = extractTagContent(inner, 'TW');

  const rfMatch = /<RF\s+([^<>]+)>/i.exec(inner);
  const twCat = rfMatch ? cleanText(rfMatch[1]) : '';

  const strongs = [];
  RE_STRONG_TAG.lastIndex = 0;
  let sm;
  while ((sm = RE_STRONG_TAG.exec(inner)) !== null) {
    const code = `${sm[1].toUpperCase()}${sm[2]}`;
    if (code !== 'H0' && code !== 'G0') pushUnique(strongs, code);
  }

  const morphs = [];
  RE_MORPH_TAG.lastIndex = 0;
  let mm;
  while ((mm = RE_MORPH_TAG.exec(inner)) !== null) {
    const cleanMorph = cleanText(String(mm[1] || '').replace(/\s+l="[^"]*"/gi, ''));
    if (cleanMorph) pushUnique(morphs, cleanMorph);
  }

  if (!surface && !lemma && !translit && !gloss) return null;

  const surfaceDisplay = `${punctBefore}${surface}${punctAfter}`.trim();

  return {
    mode: 'interlinear_uw',
    wordId: wordNum,
    wordNum,
    twCat,
    variantLevel: 0,
    variantStart: false,
    variantEnd: false,
    variantSigla: '',
    surfaceDisplay,
    hebrewEquiv: '',
    strongs,
    morphs,
    translit,
    phonetic: '',
    lemmaTranslit: '',
    hgkList: [],
    lnList: [],
    gloss,
    enGloss: '',
    detailFnToken: '',
    variantFnToken: '',
    lemma,
    consLex: '',
    extra: '',
    freq: '',
    sheCode: '',
    bdbs: [],
    twots: [],
    ges: [],
    endsWord: true
  };
}

function parseInterlinearVimsRecord(inner, variantMeta = null) {
  const wtMatch = /<wt(?:\s+[^>]*)?>([^<]*)/.exec(inner);
  const surface = wtMatch ? cleanText(wtMatch[1]) : '';
  const lemma = extractFlexTagContent(inner, 'X');
  const e2Raw = extractFlexTagContent(inner, 'E2');
  const e1Raw = extractFlexTagContent(inner, 'E1');

  let translit = '';
  let e2Gloss = '';
  if (e2Raw) {
    const [left, ...rest] = e2Raw.split(/[\uFF5C|]/);
    translit = cleanText(left || '');
    e2Gloss = cleanText(rest.join(' | '));
  }

  const gloss = e1Raw || e2Gloss;

  const strongs = [];
  RE_STRONG_TAG.lastIndex = 0;
  let sm;
  while ((sm = RE_STRONG_TAG.exec(inner)) !== null) {
    const code = `${sm[1].toUpperCase()}${sm[2]}`;
    if (code !== 'H0' && code !== 'G0') pushUnique(strongs, code);
  }

  const morphs = [];
  RE_MORPH_TAG.lastIndex = 0;
  let mm;
  while ((mm = RE_MORPH_TAG.exec(inner)) !== null) {
    const cleanMorph = cleanText(String(mm[1] || '').replace(/\s+l="[^"]*"/gi, ''));
    if (cleanMorph) pushUnique(morphs, cleanMorph);
  }

  if (!surface && !lemma && !translit && !gloss) return null;

  return {
    mode: 'interlinear_vims',
    wordId: '',
    wordNum: '',
    twCat: '',
    variantLevel: variantMeta ? variantMeta.level : 0,
    variantStart: Boolean(variantMeta && variantMeta.start),
    variantEnd: Boolean(variantMeta && variantMeta.end),
    variantSigla: variantMeta ? variantMeta.sigla : '',
    surfaceDisplay: surface || lemma,
    hebrewEquiv: '',
    strongs,
    morphs,
    translit,
    phonetic: '',
    lemmaTranslit: '',
    hgkList: [],
    lnList: [],
    gloss,
    enGloss: '',
    detailFnToken: '',
    variantFnToken: '',
    lemma,
    consLex: '',
    extra: '',
    freq: '',
    sheCode: '',
    bdbs: [],
    twots: [],
    ges: [],
    endsWord: true
  };
}

function parseShebanqRecord(inner, variantMeta = null) {
  if (/<Mn(?:\s+[^>]*)?>[\s\S]*?<\/Mn>/i.test(inner)) {
    return parseInterlinearMnRecord(inner);
  }

  if (/<A>[\s\S]*?<\/A>/i.test(inner) && !/<w>/i.test(inner)) {
    return parseInterlinearSyriacRecord(inner);
  }

  if (/<wt>[\s\S]*?(?:<X>|<E1>|<E2>)/i.test(inner) && !/<w>/i.test(inner)) {
    return parseInterlinearVimsRecord(inner, variantMeta);
  }

  if (/<(G|H)(?:\s+[^>]*)?>[\s\S]*?<\/\1>/i.test(inner) && !/<w>/i.test(inner)) {
    return parseInterlinearUwRecord(inner);
  }

  const parts = inner.split(/<w>/i);

  const isBhseV5 =
    parts.length >= 8 &&
    parts.length < 11 &&
    (inner.includes('\u300E') || inner.includes('\u300A'));

  if (isBhseV5) {
    const wordId = cleanText(parts[1]);
    const translit = cleanText(parts[2]);
    const gloss = cleanText(parts[3]);
    const sheRaw = cleanText(parts[4]);
    const lemma = cleanText(parts[5]);
    const surface = cleanText(parts[6]);
    const rawTrailer = String(parts[7] || '');
    const lexField = String(parts[8] || '');

    if (!surface && !lemma && !gloss) return null;

    const endsWord = rawTrailer.length > 0;
    const visibleTrailer = cleanText(rawTrailer);
    let surfaceDisplay = surface || lemma;
    if (visibleTrailer) {
      surfaceDisplay = rawTrailer.startsWith(' ')
        ? `${surfaceDisplay} ${visibleTrailer}`.trim()
        : `${surfaceDisplay}${visibleTrailer}`;
    }

    const lex = parseBhseLexicals(lexField);
    const sheCode = /^SHE[1-9]\d*$/i.test(sheRaw) ? sheRaw.toUpperCase() : '';

    return {
      mode: 'bhse_v5',
      wordId,
      wordNum: '',
      twCat: '',
      variantLevel: 0,
      variantStart: false,
      variantEnd: false,
      variantSigla: '',
      translit,
      phonetic: '',
      lemmaTranslit: '',
      hebrewEquiv: '',
      gloss,
      enGloss: '',
      detailFnToken: '',
      variantFnToken: '',
      extra: '',
      lemma: lemma || '',
      consLex: '',
      freq: '',
      sheCode,
      strongs: lex.strongs,
      morphs: [],
      hgkList: [],
      lnList: [],
      bdbs: lex.bdbs,
      twots: lex.twots,
      ges: lex.ges,
      surfaceDisplay,
      endsWord
    };
  }

  // Formato SHEBANQ v4 original (11+ campos)
  if (parts.length < 11) return null;

  const wordId = cleanText(parts[1]);
  const translit = cleanText(parts[2]);
  const gloss = cleanText(parts[3]);
  const extra = cleanText(parts[4]);
  const { freq, consLex } = parseFreqAndLex(parts[6]);
  const lemma = cleanText(parts[5]) || consLex;
  const surface = cleanText(parts[10]);
  const rawTrailer = String(parts[11] || '');
  const endsWord = rawTrailer.length > 0;
  const visibleTrailer = cleanText(rawTrailer);

  let surfaceDisplay = surface;
  if (visibleTrailer) {
    surfaceDisplay = rawTrailer.startsWith(' ')
      ? `${surface} ${visibleTrailer}`.trim()
      : `${surface}${visibleTrailer}`;
  }

  return {
    mode: 'shebanq_v4',
    wordId,
    wordNum: '',
    twCat: '',
    variantLevel: 0,
    variantStart: false,
    variantEnd: false,
    variantSigla: '',
    translit,
    phonetic: '',
    lemmaTranslit: '',
    hebrewEquiv: '',
    gloss,
    enGloss: '',
    detailFnToken: '',
    variantFnToken: '',
    extra,
    lemma,
    consLex,
    freq,
    sheCode: '',
    strongs: [],
    morphs: [],
    hgkList: [],
    lnList: [],
    bdbs: [],
    twots: [],
    ges: [],
    surfaceDisplay,
    endsWord
  };
}

function renderGloss(rawGloss, extraCls = '') {
  const txt = cleanText(rawGloss);
  const clsSuffix = extraCls ? ` ${extraCls}` : '';
  if (!txt) return '';

  const markerMatch = RE_BRACKET_MARKER.exec(txt);
  if (markerMatch) {
    return `<span class="shb-gloss is-gram${clsSuffix}" dir="ltr">[${escapeHtml(markerMatch[1])}]</span>`;
  }

  if (/^\[[^\]]+\]$/.test(txt)) {
    return `<span class="shb-gloss is-gram${clsSuffix}" dir="ltr">${escapeHtml(txt)}</span>`;
  }

  return `<span class="shb-gloss${clsSuffix}" dir="ltr">${escapeHtml(txt)}</span>`;
}

function renderLemmaSpan(rawLemma, consLex = '') {
  const cleanLemma = cleanText(rawLemma);
  if (!cleanLemma) return '';
  const lemmaDir = RE_HEBREW.test(cleanLemma) ? 'rtl' : 'ltr';
  const cleanCons = cleanText(consLex);
  const consAttr = cleanCons && cleanCons !== cleanLemma
    ? ` data-lemma-cons="${escapeHtml(cleanCons)}"`
    : '';
  return (
    `<span class="shb-lemma is-clickable" dir="${lemmaDir}" role="button" tabindex="0" ` +
    `data-lemma-lookup="${escapeHtml(cleanLemma)}"${consAttr} ` +
    `title="Consultar lema no dicionário">${escapeHtml(cleanLemma)}</span>`
  );
}

function renderFreqSpan(rawFreq, consLex = '', lemma = '') {
  const cleanFreq = cleanText(rawFreq);
  if (!cleanFreq) return '';

  const cleanCons = cleanText(consLex);
  const cleanLemma = cleanText(lemma);
  const searchTerm = (cleanCons && cleanCons.length >= 2)
    ? cleanCons
    : (cleanLemma || cleanCons);

  if (!searchTerm) {
    return `<span class="shb-freq" dir="ltr">${escapeHtml(cleanFreq)}</span>`;
  }

  const freqParts = cleanFreq.split('/');
  const labelRef = cleanCons || cleanLemma;
  const desc = freqParts.length === 2
    ? `${freqParts[0]} ocorrências da forma / ${freqParts[1]} do lema (${labelRef})`
    : `Frequência ${cleanFreq} (${labelRef})`;
  const title = `${desc} — toque para ver ocorrências na Bíblia`;

  return (
    `<span class="shb-freq is-clickable" dir="ltr" role="button" tabindex="0" ` +
    `data-freq-query="${escapeHtml(searchTerm)}" ` +
    `data-freq-label="${escapeHtml(cleanFreq)}" ` +
    `data-freq-lemma="${escapeHtml(cleanLemma || cleanCons)}" ` +
    `title="${escapeHtml(title)}">${escapeHtml(cleanFreq)}</span>`
  );
}

function renderLexRow(items, cls, dataAttr) {
  if (!items || !items.length) return '';
  const chips = items
    .map((code) => `<span class="shb-tag ${cls}" data-${dataAttr}="${escapeHtml(code)}">${escapeHtml(code)}</span>`)
    .join('');
  return `<div class="shb-lex-row" dir="ltr">${chips}</div>`;
}

function renderMorpheme(item, opts) {
  const origDir = RE_HEBREW.test(item.surfaceDisplay) ? 'rtl' : 'ltr';
  const attrs = [
    item.wordId ? `data-word-id="${escapeHtml(item.wordId)}"` : '',
    item.lemma ? `data-lemma="${escapeHtml(item.lemma)}"` : '',
    item.sheCode ? `data-she="${escapeHtml(item.sheCode)}"` : '',
    item.twCat ? `data-tw-cat="${escapeHtml(item.twCat)}"` : '',
    item.variantLevel ? `data-variant="${item.variantLevel}"` : ''
  ].filter(Boolean).join(' ');

  const extraLines = [];
  let extraCount = 0;

  const pushLayer = (html) => {
    if (!html) return;
    extraLines.push(html);
    extraCount++;
  };

  // Monta as camadas extras de acordo com o subformato e as opções de visibilidade
  if (item.mode === 'interlinear_syriac') {
    if (opts.showMorph && item.morphs.length) {
      pushLayer(renderLexRow(item.morphs, 'v-morph shb-tag--morph', 'morph'));
    }
    if (opts.showStrongs && item.strongs.length) {
      pushLayer(renderLexRow(item.strongs, 'v-strong shb-tag--strong', 'strong'));
    }
    if (opts.showLemma && item.hebrewEquiv) {
      pushLayer(`<span class="shb-he-equiv" dir="rtl">${escapeHtml(item.hebrewEquiv)}</span>`);
    }
    if (opts.showLemma && item.lemma) {
      pushLayer(renderLemmaSpan(item.lemma));
    }
    if (opts.showTranslit && item.translit) {
      pushLayer(`<span class="shb-translit" dir="ltr">${escapeHtml(item.translit)}</span>`);
    }
    if (opts.showGloss && item.gloss) {
      pushLayer(renderGloss(item.gloss, 'shb-uw-tw'));
    }
  } else if (item.mode === 'interlinear_ognt') {
    if (opts.showMorph && item.morphs.length) {
      pushLayer(renderLexRow(item.morphs, 'v-morph shb-tag--morph', 'morph'));
    }
    if (opts.showStrongs && item.strongs.length) {
      pushLayer(renderLexRow(item.strongs, 'v-strong shb-tag--strong', 'strong'));
    }
    if (opts.showLexCodes && ((item.lnList && item.lnList.length) || (item.hgkList && item.hgkList.length))) {
      const domainChips = [];
      if (item.lnList && item.lnList.length) {
        domainChips.push(
          `<span class="shb-tag shb-tag--bdb" data-ln="${escapeHtml(item.lnList.join(','))}">LN ${escapeHtml(item.lnList.join(', '))}</span>`
        );
      }
      if (item.hgkList && item.hgkList.length) {
        for (const gk of item.hgkList) {
          domainChips.push(
            `<span class="shb-tag shb-tag--ges" data-gk="${escapeHtml(gk)}">${escapeHtml(gk)}</span>`
          );
        }
      }
      if (domainChips.length) {
        pushLayer(`<div class="shb-lex-row" dir="ltr">${domainChips.join('')}</div>`);
      }
    }
    if (opts.showLemma && item.lemma) {
      pushLayer(renderLemmaSpan(item.lemma));
    }
    if (opts.showTranslit && item.translit) {
      pushLayer(`<span class="shb-translit" dir="ltr">${escapeHtml(item.translit)}</span>`);
    }
    if (opts.showTranslit && item.phonetic) {
      pushLayer(`<span class="shb-tf" dir="ltr">${escapeHtml(item.phonetic)}</span>`);
    }
    if (opts.showGloss && item.gloss) {
      pushLayer(renderGloss(item.gloss, 'shb-uw-tw'));
    }
    if (opts.showGloss && item.enGloss) {
      pushLayer(`<span class="shb-en-gloss" dir="ltr">${escapeHtml(item.enGloss)}</span>`);
    }
    if (opts.showFootnotes && (item.detailFnToken || item.variantFnToken)) {
      const btns = [];
      if (item.detailFnToken) btns.push(`<span class="shb-act-more">${item.detailFnToken}</span>`);
      if (item.variantFnToken) btns.push(`<span class="shb-act-var">${item.variantFnToken}</span>`);
      if (btns.length) {
        pushLayer(`<div class="shb-ognt-actions" dir="ltr">${btns.join('')}</div>`);
      }
    }
  } else if (item.mode === 'interlinear_tortoise') {
    if (opts.showMorph && item.morphs.length) {
      pushLayer(renderLexRow(item.morphs, 'v-morph shb-tag--morph', 'morph'));
    }
    if (opts.showStrongs && item.strongs.length) {
      pushLayer(renderLexRow(item.strongs, 'v-strong shb-tag--strong', 'strong'));
    }
    if (opts.showLemma && item.lemma) {
      pushLayer(renderLemmaSpan(item.lemma));
    }
    if (opts.showTranslit && item.translit) {
      pushLayer(`<span class="shb-translit" dir="ltr">${escapeHtml(item.translit)}</span>`);
    }
    if (opts.showTranslit && item.phonetic) {
      pushLayer(`<span class="shb-tf" dir="ltr">${escapeHtml(item.phonetic)}</span>`);
    }
    if (opts.showTranslit && item.lemmaTranslit) {
      pushLayer(`<span class="shb-lt" dir="ltr">${escapeHtml(item.lemmaTranslit)}</span>`);
    }
    if (opts.showGloss && item.gloss) {
      pushLayer(renderGloss(item.gloss, 'shb-uw-tw'));
    }
  } else if (item.mode === 'interlinear_uw' || item.mode === 'interlinear_vims') {
    if (opts.showMorph && item.morphs.length) {
      pushLayer(renderLexRow(item.morphs, 'v-morph shb-tag--morph', 'morph'));
    }
    if (opts.showStrongs && item.strongs.length) {
      pushLayer(renderLexRow(item.strongs, 'v-strong shb-tag--strong', 'strong'));
    }
    if (opts.showLemma && item.lemma) {
      pushLayer(renderLemmaSpan(item.lemma));
    }
    if (opts.showTranslit && item.translit) {
      pushLayer(`<span class="shb-translit" dir="ltr">${escapeHtml(item.translit)}</span>`);
    }
    if (opts.showGloss && item.gloss) {
      pushLayer(renderGloss(item.gloss, 'shb-uw-tw'));
    }
  } else if (item.mode === 'interlinear_mn') {
    if (opts.showMorph && item.morphs.length) {
      pushLayer(renderLexRow(item.morphs, 'v-morph shb-tag--morph', 'morph'));
    }
    if (opts.showStrongs && item.strongs.length) {
      pushLayer(renderLexRow(item.strongs, 'v-strong shb-tag--strong', 'strong'));
    }
    if (opts.showLexCodes && item.hgkList.length) {
      pushLayer(renderLexRow(item.hgkList, 'shb-tag--bdb', 'hgk'));
    }
    if (opts.showLemma && item.lemma) {
      pushLayer(renderLemmaSpan(item.lemma));
    }
    if (opts.showTranslit && item.translit) {
      pushLayer(`<span class="shb-translit shb-th" dir="ltr">${escapeHtml(item.translit)}</span>`);
    }
    if (opts.showTranslit && item.phonetic) {
      pushLayer(`<span class="shb-phonetic" dir="ltr">${escapeHtml(item.phonetic)}</span>`);
    }
    if (opts.showGloss && item.gloss) {
      pushLayer(renderGloss(item.gloss, 'shb-pt'));
    }
  } else if (item.mode === 'bhse_v5') {
    if (opts.showStrongs && item.strongs.length) {
      pushLayer(renderLexRow(item.strongs, 'v-strong shb-tag--strong', 'strong'));
    }
    if (opts.showLexCodes && item.bdbs.length) {
      pushLayer(renderLexRow(item.bdbs, 'shb-tag--bdb', 'bdb'));
    }
    if (opts.showLexCodes && item.twots.length) {
      pushLayer(renderLexRow(item.twots, 'shb-tag--twot', 'twot'));
    }
    if (opts.showLexCodes && item.ges.length) {
      pushLayer(renderLexRow(item.ges, 'shb-tag--ges', 'ges'));
    }
    if (opts.showLemma && item.lemma) {
      pushLayer(renderLemmaSpan(item.lemma, item.consLex));
    }
    if (opts.showTranslit && item.translit) {
      pushLayer(`<span class="shb-translit" dir="ltr">${escapeHtml(item.translit)}</span>`);
    }
    if (opts.showGloss && item.gloss) {
      pushLayer(renderGloss(item.gloss));
    }
  } else {
    // SHEBANQ v4
    if (opts.showMorph && item.extra) {
      pushLayer(`<span class="shb-extra" dir="ltr">${escapeHtml(item.extra)}</span>`);
    }
    if (opts.showLemma && item.lemma) {
      pushLayer(renderLemmaSpan(item.lemma, item.consLex));
    }
    if (opts.showTranslit && item.translit) {
      pushLayer(`<span class="shb-translit" dir="ltr">${escapeHtml(item.translit)}</span>`);
    }
    if (opts.showGloss && item.gloss) {
      pushLayer(renderGloss(item.gloss));
    }
    if (opts.showLexCodes && item.freq) {
      pushLayer(renderFreqSpan(item.freq, item.consLex, item.lemma));
    }
  }

  const wnHtml = (item.wordNum && opts.showLexCodes && extraCount > 0)
    ? `<sub class="shb-wn">${escapeHtml(item.wordNum)}</sub>`
    : '';
  const openBracket = (item.variantLevel >= 2 && item.variantStart)
    ? '<span class="shb-var-bracket">[</span>'
    : '';
  const closeBracket = (item.variantLevel >= 2 && item.variantEnd)
    ? '<span class="shb-var-bracket">]</span>'
    : '';
  const siglaHtml = (item.variantEnd && item.variantSigla && opts.showLexCodes)
    ? `<sup class="shb-var-sigla">${escapeHtml(item.variantSigla)}</sup>`
    : '';

  const origHtml = item.surfaceDisplay
    ? `<span class="shb-orig" dir="${origDir}">${openBracket}${escapeHtml(item.surfaceDisplay)}${closeBracket}${wnHtml}${siglaHtml}</span>`
    : (extraCount > 0 ? '<span class="shb-orig is-elided" dir="ltr" title="Morfema elidido">&middot;</span>' : '');

  if (!origHtml && !extraLines.length) {
    return { html: '', extraCount: 0 };
  }

  const modeClsMap = {
    interlinear_syriac: ' is-syriac',
    interlinear_ognt: ' is-ognt',
    interlinear_tortoise: ' is-tor',
    interlinear_vims: ' is-vims',
    interlinear_uw: ' is-uw',
    interlinear_mn: ' is-mn',
    bhse_v5: ' is-bhse'
  };
  const modeCls = modeClsMap[item.mode] || '';

  return {
    html: `<div class="shb-morph${modeCls}"${attrs ? ` ${attrs}` : ''}>${origHtml}${extraLines.join('')}</div>`,
    extraCount
  };
}

export function formatShebanqBhsHtml(rawHtml, verseNum = null, options = {}) {
  const opts = normalizeDisplayOptions(options);
  const source = String(rawHtml || '')
    .replace(/<KQ>[\s\S]*?<\/?kq>/gi, '')
    .replace(/<(?:CM|CL|CI)>/gi, '');

  const ctx = {
    footnotes: Array.isArray(options.footnotes) ? options.footnotes : null,
    footnoteLabels: Array.isArray(options.footnoteLabels) ? options.footnoteLabels : null
  };

  const groups = [];
  let currentGroup = [];
  let isRtlVerse = false;

  const pushParsed = (parsed) => {
    if (!parsed) return;
    if (
      RE_HEBREW.test(parsed.surfaceDisplay) ||
      RE_HEBREW.test(parsed.lemma) ||
      RE_HEBREW.test(parsed.hebrewEquiv)
    ) {
      isRtlVerse = true;
    }
    currentGroup.push(parsed);
    if (parsed.endsWord) {
      groups.push(currentGroup);
      currentGroup = [];
    }
  };

  if (RE_INTERLINEAR_OGNT.test(source)) {
    RE_OGNT_RECORD.lastIndex = 0;
    let m;
    while ((m = RE_OGNT_RECORD.exec(source)) !== null) {
      pushParsed(parseInterlinearOgntRecord(m[1] || '', m[2] || '', ctx));
    }
  } else if (RE_INTERLINEAR_TORTOISE.test(source) && !source.includes('\u300C')) {
    RE_TORTOISE_RECORD.lastIndex = 0;
    let m;
    while ((m = RE_TORTOISE_RECORD.exec(source)) !== null) {
      pushParsed(parseInterlinearTortoiseRecord(m[1] || ''));
    }
  } else if (/<V\d+>/i.test(source)) {
    RE_TOKEN_OR_VARIANT.lastIndex = 0;
    let m;
    while ((m = RE_TOKEN_OR_VARIANT.exec(source)) !== null) {
      if (m[1] !== undefined) {
        const level = Number(m[1]) || 1;
        const innerBlock = m[2] || '';
        const sigla = cleanText(String(m[3] || '').replace(/<[^>]*>/g, ''));

        const innerRecords = [];
        const localRe = /\u300C([\s\S]*?)\u300D/g;
        let rm;
        while ((rm = localRe.exec(innerBlock)) !== null) {
          innerRecords.push(rm[1] || '');
        }

        for (let i = 0; i < innerRecords.length; i++) {
          const parsed = parseShebanqRecord(innerRecords[i], {
            level,
            start: i === 0,
            end: i === innerRecords.length - 1,
            sigla
          });
          pushParsed(parsed);
        }
      } else if (m[4] !== undefined) {
        pushParsed(parseShebanqRecord(m[4], null));
      }
    }
  } else {
    RE_RECORD.lastIndex = 0;
    let m;
    while ((m = RE_RECORD.exec(source)) !== null) {
      pushParsed(parseShebanqRecord(m[1] || '', null));
    }
  }

  if (currentGroup.length) {
    groups.push(currentGroup);
  }

  if (!groups.length) return '';

  const cards = [];
  if (verseNum) {
    cards.push(`<span class="il-vnum">${verseNum}</span>`);
  }

  for (const grp of groups) {
    const renderedMorphs = grp.map((it) => renderMorpheme(it, opts)).filter((r) => Boolean(r.html));
    if (!renderedMorphs.length) continue;

    const maxExtra = Math.max(0, ...renderedMorphs.map((r) => r.extraCount));
    const boxCls = maxExtra >= 2 ? ' is-boxed' : (maxExtra === 1 ? ' is-unboxed' : ' is-plain');
    const multiClass = renderedMorphs.length > 1 ? ' is-compound' : '';
    const isAltVariant = grp.some((it) => it.variantLevel >= 2);
    const variantClass = isAltVariant ? ' is-variant' : '';

    cards.push(
      `<div class="shb-word${boxCls}${multiClass}${variantClass}" dir="${isRtlVerse ? 'rtl' : 'ltr'}">` +
        renderedMorphs.map((r) => r.html).join('') +
      '</div>'
    );
  }

  if (cards.length <= (verseNum ? 1 : 0)) return '';

  return (
    '<div class="il-block il-q-block shb-block">' +
      `<div class="il-flow il-q-flow shb-flow" dir="${isRtlVerse ? 'rtl' : 'ltr'}">${cards.join('')}</div>` +
    '</div>'
  );
}

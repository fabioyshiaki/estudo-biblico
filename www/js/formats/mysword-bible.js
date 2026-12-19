import { nativeBridge } from '../bridge/native-bridge.js';
import {
  hasHebrewScript,
  isBilingualAncientText,
  isMultiSectionText,
  formatInterlinearHtml,
  isReverseInterlinearQ,
  formatReverseInterlinearQHtml
} from './interlinear.js';
import {
  isTothtTaggedText,
  formatTothtHtml
} from './linguistic-totht.js';
import {
  isShebanqBhsText,
  formatShebanqBhsHtml
} from './linguistic-shebanq.js';
import {
  isOpenTextLinguisticHtml,
  formatOpenTextHtml
} from './linguistic-opentext.js';
import {
  isBibliaReveladaOmega,
  processBibliaReveladaOmega
} from './biblia-revelada-omega.js';
import {
  isBibliaUcrt,
  formatUcrtHtml
} from './biblia-ucrt.js';
import {
  classifyStudyNote,
  formatStudyNoteHtml
} from './study-notes-formatter.js';

const NAMED_ENTITIES = {
  nbsp: ' ', middot: '·', mdash: '—', ndash: '–', hellip: '…',
  ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', laquo: '«', raquo: '»',
  copy: '©', reg: '®', trade: '™', deg: '°', plusmn: '±', sect: '§',
  para: '¶', bull: '•', ordf: 'ª', ordm: 'º', iquest: '¿', iexcl: '¡',
  aacute: 'á', agrave: 'à', acirc: 'â', atilde: 'ã', auml: 'ä', aring: 'å',
  Aacute: 'Á', Agrave: 'À', Acirc: 'Â', Atilde: 'Ã', Auml: 'Ä', Aring: 'Å',
  eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë',
  Eacute: 'É', Egrave: 'È', Ecirc: 'Ê', Euml: 'Ë',
  iacute: 'í', igrave: 'ì', icirc: 'î', iuml: 'ï',
  Iacute: 'Í', Igrave: 'Ì', Icirc: 'Î', Iuml: 'Ï',
  oacute: 'ó', ograve: 'ò', ocirc: 'ô', otilde: 'õ', ouml: 'ö',
  Oacute: 'Ó', Ograve: 'Ò', Ocirc: 'Ô', Otilde: 'Õ', Ouml: 'Ö',
  uacute: 'ú', ugrave: 'ù', ucirc: 'û', uuml: 'ü',
  Uacute: 'Ú', Ugrave: 'Ù', Ucirc: 'Û', Uuml: 'Ü',
  ccedil: 'ç', Ccedil: 'Ç', ntilde: 'ñ', Ntilde: 'Ñ',
  yacute: 'ý', Yacute: 'Ý', yuml: 'ÿ', szlig: 'ß',
  aelig: 'æ', AElig: 'Æ', oelig: 'œ', OElig: 'Œ'
};

const RE_SELO_TAG = /<SELO[A-Za-z0-9_-]*(?:\s+(?:(?!>|<).)*)?>([\s\S]*?)<\/?SELO[A-Za-z0-9_-]*>/gi;
const RE_INTERLINEAR_Q = /<Q(?:\s+[^>]*)?>[\s\S]*?(?:<\/Q>|<q>)/;
const RE_SHORT_BIBLE_REF = /^(?:[123]\s*)?[A-Za-zÀ-ÿ]{2,6}\.?\s+\d+[:.]\d+(?:\s*[-–—]\s*\d+)?$/;
const RE_ANY_WORD_LEX_TOKEN = /[\u0003\u0004\u0005]\d+[\u0003\u0004\u0005]/;
const RE_TRAILING_PUNCT_ONLY = /^[.,;:!?…»”’)\]}׃־·]+$/;
const RE_LEADING_PUNCT_ONLY = /^[«“‘(\[{¡¿—–-]+$/;

const RESERVED_MULTI_TAGS = new Set([
  'BR', 'HR', 'TR', 'TD', 'TH', 'LI', 'UL', 'OL', 'EM', 'SUP', 'SUB',
  'DIV', 'SPAN', 'FONT', 'FR', 'FI', 'FO', 'FU', 'RF', 'TS', 'TS1',
  'TS2', 'TS3', 'CM', 'CL', 'CI', 'PI', 'PF', 'RX', 'VT', 'NT', 'OT',
  'WG', 'WH', 'WT', 'WL', 'KQ', 'TW', 'CN', 'E1', 'E2', 'V1', 'V2',
  'NB1', 'NB2', 'BOX', 'WORD', 'LN', 'GN', 'MN', 'WN', 'TF', 'KO',
  'LX', 'ES', 'IT', 'LT', 'ST', 'VR', 'VG', 'NO', 'BO', 'PM', 'ND'
]);

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function decodeNumericEntities(str) {
  return String(str || '')
    .replace(/&#(\d+);/g, (match, dec) => {
      const code = Number(dec);
      if (code === 39) return "'";
      if (!Number.isFinite(code) || code < 128 || code > 0x10FFFF) return match;
      try {
        return String.fromCodePoint(code);
      } catch (err) {
        return match;
      }
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (match, hex) => {
      const code = parseInt(hex, 16);
      if (code === 0x27) return "'";
      if (!Number.isFinite(code) || code < 128 || code > 0x10FFFF) return match;
      try {
        return String.fromCodePoint(code);
      } catch (err) {
        return match;
      }
    });
}

function decodeCommonEntities(str) {
  return String(str || '').replace(/&(?:amp;)?([a-zA-Z]+);/g, (match, name) => {
    if (Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, name)) {
      return NAMED_ENTITIES[name];
    }
    const lower = name.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, lower)) {
      return NAMED_ENTITIES[lower];
    }
    return match;
  });
}

function normalizeStrongCode(lang, rest) {
  const cleaned = String(rest || '').replace(/\uFF0B/g, '+').trim();
  if (!cleaned || cleaned === '0') return '';
  // Remove sufixo 's' de repetição/continuação (ex.: <WG5316s> -> G5316) para manter busca no léxico
  const base = cleaned.replace(/^(\d+)s$/i, '$1');
  return `${lang.toUpperCase()}${base}`;
}

function stripTagsPlain(str) {
  const withLex = String(str || '')
    .replace(/<W([GH])(\d[^<>]*)>/gi, (_, lang, num) => {
      const code = normalizeStrongCode(lang, num);
      return code ? ` ${code} ` : ' ';
    })
    .replace(/<WT([^<>]+)>/gi, (_, morph) => ` ${String(morph).replace(/\s+l=(?:"[^"]*"|'[^']*')/gi, '').trim()} `)
    .replace(/<WL([^<>]+)>/gi, (_, lemma) => ` ${String(lemma).trim()} `);

  return decodeCommonEntities(
    decodeNumericEntities(withLex)
      .replace(/<\/?(?:p|div|br|li|h[1-6])(?:\s+[^>]*)?>/gi, '\n')
      .replace(/<[^>]*>/g, ' ')
  )
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function stripEscapedTags(str) {
  return String(str || '')
    .replace(/&lt;(?:(?!&gt;).)*&gt;/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function getRowField(row, targetLower) {
  if (!row || typeof row !== 'object') return undefined;
  for (const key of Object.keys(row)) {
    if (key.toLowerCase() === targetLower) {
      return row[key];
    }
  }
  return undefined;
}

function extractAttrLabel(attrStr) {
  if (!attrStr) return '';
  const m = /\bq\s*=\s*(?:'([^']*)'|"([^"]*)"|([^>]+))/i.exec(attrStr);
  const raw = m ? (m[1] ?? m[2] ?? m[3] ?? '') : '';
  return decodeCommonEntities(decodeNumericEntities(raw)).trim();
}

function restoreFootnotes(html, footnoteLabels = [], showFootnotes = true) {
  if (!showFootnotes) {
    return String(html || '')
      .replace(/\u0002(\d+)\u0002/g, '')
      .replace(/\u0001(\d+)\u0001/g, '');
  }

  return String(html || '')
    .replace(/\u0002(\d+)\u0002/g, (_, idxStr) => {
      const idx = Number(idxStr);
      const label = footnoteLabels[idx] || 'Nota de estudo';
      return `<div class="v-ts-note"><button type="button" class="v-fn-btn v-fn-chip" data-fn-idx="${idx}" aria-label="Ver nota de estudo">${escapeHtml(label)}</button></div>`;
    })
    .replace(/\u0001(\d+)\u0001/g, (_, idxStr) => {
      const idx = Number(idxStr);
      const label = footnoteLabels[idx] || '*';
      const extraCls = label.length > 2 ? ' v-fn-chip' : '';
      return `<button type="button" class="v-fn-btn${extraCls}" data-fn-idx="${idx}" aria-label="Ver nota de rodapé">${escapeHtml(label)}</button>`;
    });
}

function stripInlinePilcrow(str) {
  return String(str || '')
    .replace(/([.,;:!?])¶(?=\S)/g, '$1 ')
    .replace(/[ \t]*¶(?=[ \t]|$|[.,;:!?)}\]])/g, '')
    .replace(/¶/g, '');
}

/**
 * Remove marcadores H / G sobrescritos, colchetes [H ...] / [G ...] e links vazios de Strong,
 * preservando integralmente os tokens de Strong (\u0003), Morfologia (\u0004) e Lema (\u0005).
 */
function stripBareStrongPlaceholders(str) {
  const cleanInnerForCheck = (inner) => String(inner || '')
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:nbsp|thinsp|ensp|emsp|#160|#8201|#8203);/gi, ' ')
    .replace(/[\u00A0\u2000-\u200D\uFEFF]/g, ' ')
    .trim();

  const isBareMarker = (inner) => {
    const plain = cleanInnerForCheck(inner);
    if (!plain) return false;
    return /^(?:[\[(]?\s*[HGᴴᴳ]\s*[\])]?(?:[\s,;]+)?)+$/.test(plain);
  };

  const replaceWithSmartSpace = (fullStr, offset, matchLen) => {
    const prevSlice = fullStr.slice(0, offset).replace(/(?:<[^>]*>)+$/, '');
    const nextSlice = fullStr.slice(offset + matchLen).replace(/^(?:<[^>]*>)+/, '');
    const prevChar = prevSlice.slice(-1);
    const nextChar = nextSlice.charAt(0);
    if (
      prevChar &&
      nextChar &&
      /[\p{L}\p{N}\p{M}]/u.test(prevChar) &&
      /[\p{L}\p{N}\p{M}]/u.test(nextChar)
    ) {
      return ' ';
    }
    return '';
  };

  let out = String(str || '')
    .replace(/[\u1D34\u1D33]/g, '');

  // 1. Desembrulha <sup> / <sub> contendo H/G junto com tokens Strong/Morph/Lema
  out = out.replace(
    /(\[|\()?\s*<(sup|sub)(?:\s+[^>]*)?>\s*(?:<font\b[^>]*>\s*)?(?:[\[(]?\s*[HG]\s*[\])]?\s*)*(?:&(?:nbsp|thinsp);|\s)*((?:[\u0003\u0004\u0005]\d+[\u0003\u0004\u0005](?:&(?:nbsp|thinsp);|\s)*)+)(?:\s*<\/font>)?\s*<\/\2>\s*(\]|\))?/gi,
    (_, openBr, _tag, tokensBlock, closeBr) => {
      const hasOuterBrackets = (openBr === '[' && closeBr === ']') || (openBr === '(' && closeBr === ')');
      const keepOpen = openBr && !hasOuterBrackets ? openBr : '';
      const keepClose = closeBr && !hasOuterBrackets ? closeBr : '';
      return `${keepOpen} ${tokensBlock.trim()} ${keepClose}`;
    }
  );

  // 2. Desembrulha colchetes [H \u00030\u0003] e [G \u00030\u0003]
  out = out.replace(
    /\[\s*[HG]\s*((?:[\u0003\u0004\u0005]\d+[\u0003\u0004\u0005]\s*)+)\]/g,
    (_, tokensBlock) => ` ${tokensBlock.trim()} `
  );

  // 3. Remove links Strong cujo texto visível é apenas H, G, [H] ou [G]
  out = out.replace(
    /(\[|\()?<a\b[^>]*\bhref\s*=\s*(?:"s?[GH]\d[^"]*"|'s?[GH]\d[^']*')[^>]*>([\s\S]*?)<\/a>(\]|\))?/gi,
    (match, openBr, inner, closeBr, offset, fullStr) => {
      if (!isBareMarker(inner)) return match;
      const hasOuterBrackets = (openBr === '[' && closeBr === ']') || (openBr === '(' && closeBr === ')');
      const keepOpen = openBr && !hasOuterBrackets ? openBr : '';
      const keepClose = closeBr && !hasOuterBrackets ? closeBr : '';
      const spacer = keepOpen || keepClose ? '' : replaceWithSmartSpace(fullStr, offset, match.length);
      return `${keepOpen}${spacer}${keepClose}`;
    }
  );

  // 4. Remove <sup> / <sub> vazios ou contendo apenas H, G, [H] ou [G]
  out = out.replace(
    /(\[|\()?\s*<(sup|sub)(?:\s+[^>]*)?>([\s\S]*?)<\/\2>\s*(\]|\))?/gi,
    (match, openBr, _tag, inner, closeBr, offset, fullStr) => {
      const strippedPlain = cleanInnerForCheck(inner);
      const emptyTag = strippedPlain === '';
      if (!emptyTag && !isBareMarker(inner)) return match;

      const hasOuterBrackets = (openBr === '[' && closeBr === ']') || (openBr === '(' && closeBr === ')');
      const keepOpen = openBr && !hasOuterBrackets ? openBr : '';
      const keepClose = closeBr && !hasOuterBrackets ? closeBr : '';
      const leadSpace = /^\s/.test(match) ? ' ' : '';
      const trailSpace = /\s$/.test(match) ? ' ' : '';
      const spacer = (keepOpen || keepClose || leadSpace || trailSpace)
        ? ''
        : replaceWithSmartSpace(fullStr, offset, match.length);
      return `${leadSpace}${keepOpen}${spacer}${keepClose}${trailSpace}`;
    }
  );

  // 5. Remove sobras de [H], [G] ou colchetes vazios []
  out = out.replace(/\[\s*[HG]?\s*\]/g, '');

  // 6. Remove H ou G redundante colado antes de token Strong
  out = out.replace(
    /([\])>]|[\p{Ll}])([HG])(?=\s*\u0003\d+\u0003)/gu,
    '$1 '
  );
  out = out.replace(
    /(^|\s)[HG](?=\s+\u0003\d+\u0003)/g,
    '$1'
  );

  // 7. Desembrulha tags <font> que ficaram vazias
  out = out.replace(/<font\b[^>]*>(\s*)<\/font>/gi, '$1');

  // 8. Normaliza espaços múltiplos sem alterar quebras de linha
  out = out
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([.,;:!?])/g, '$1');

  return out;
}

function applyPilcrowInitialBold(html) {
  const withLeadingBold = String(html || '').replace(
    /(^|<br>\s*)((?:<[^>]+>\s*)*)¶\s*((?:<[^>]+>\s*)*)([\s—–\-“”‘’"'(\[«¡¿]*)(\p{L})/gu,
    (_, lead, beforeTags, afterTags, punct, letter) =>
      `${lead}${beforeTags}${afterTags}${punct}<strong class="v-para-initial">${letter}</strong>`
  );
  return stripInlinePilcrow(withLeadingBold);
}

function renderStyledPiece(text, style) {
  let html = escapeHtml(text);
  if (style.nd) {
    html = `<span class="v-nd">${html}</span>`;
  }
  if (style.bold) {
    html = style.paraInitial
      ? `<strong class="v-para-initial">${html}</strong>`
      : `<strong>${html}</strong>`;
  }
  if (style.italic) {
    html = `<em class="v-italic">${html}</em>`;
  }
  if (style.underline) {
    html = `<u>${html}</u>`;
  }
  if (style.red) {
    html = `<span class="v-red">${html}</span>`;
  }
  if (style.quote) {
    html = `<span class="v-quote">${html}</span>`;
  }
  return html;
}

/**
 * Converte texto bíblico padrão com Strong, Morfologia e/ou Lema em pilhas verticais
 * padronizadas (palavra/expressão base em cima, metadados abaixo):
 * - Suporta delimitador <wt> (\u0006) mantendo expressões como "da geração" no mesmo cartão.
 * - 0 dados extras -> texto simples alinhado (.is-plain)
 * - 1 dado extra -> empilhado sem caixa (.is-unboxed)
 * - 2+ dados extras -> empilhado dentro da caixa (.is-boxed)
 */
function buildStackedStandardHtml(safeHtml, {
  verseNum = null,
  strongTokens = [],
  morphTokens = [],
  lemmaTokens = [],
  footnoteLabels = [],
  showFootnotes = true,
  isRtl = false
} = {}) {
  if (typeof document === 'undefined') return '';

  const topNotes = [];
  const bodyHtml = String(safeHtml || '').replace(/\u0002(\d+)\u0002/g, (m) => {
    topNotes.push(m);
    return '';
  });

  const tpl = document.createElement('template');
  tpl.innerHTML = bodyHtml;

  const items = [];
  let currentWord = null;
  let endedWithSpace = true;
  let wordLockedByLex = false;
  let inWtPhrase = false;
  let pendingSpace = false;
  let pendingPrefix = [];

  const ensureWord = () => {
    if (!currentWord) {
      currentWord = {
        type: 'word',
        origParts: [],
        strongs: [],
        morphs: [],
        lemmas: []
      };
      items.push(currentWord);
    }
    return currentWord;
  };

  const startNewWord = (pieceHtml) => {
    const parts = pendingPrefix.length ? [...pendingPrefix, pieceHtml] : [pieceHtml];
    pendingPrefix = [];
    currentWord = {
      type: 'word',
      origParts: parts,
      strongs: [],
      morphs: [],
      lemmas: []
    };
    items.push(currentWord);
    endedWithSpace = false;
    wordLockedByLex = false;
    pendingSpace = false;
  };

  const processTextChunk = (rawText, style) => {
    const tokenRe = /(\u0006|\u0001\d+\u0001|\u0003\d+\u0003|\u0004\d+\u0004|\u0005\d+\u0005|\s+|[^\s\u0001\u0003\u0004\u0005\u0006]+)/g;
    let m;

    while ((m = tokenRe.exec(rawText)) !== null) {
      const part = m[0];
      if (!part) continue;

      if (part === '\u0006') {
        inWtPhrase = true;
        currentWord = null;
        endedWithSpace = true;
        wordLockedByLex = false;
        pendingSpace = false;
        continue;
      }

      if (/^\s+$/.test(part)) {
        if (inWtPhrase && !wordLockedByLex && currentWord) {
          pendingSpace = true;
        } else {
          endedWithSpace = true;
        }
        continue;
      }

      if (part.startsWith('\u0003')) {
        const idx = Number(part.slice(1, -1));
        const code = strongTokens[idx];
        if (code) {
          const w = ensureWord();
          if (!w.strongs.includes(code)) w.strongs.push(code);
          wordLockedByLex = true;
          inWtPhrase = false;
          pendingSpace = false;
        }
        continue;
      }

      if (part.startsWith('\u0004')) {
        const idx = Number(part.slice(1, -1));
        const morph = morphTokens[idx];
        if (morph) {
          const w = ensureWord();
          if (!w.morphs.includes(morph)) w.morphs.push(morph);
          wordLockedByLex = true;
          inWtPhrase = false;
          pendingSpace = false;
        }
        continue;
      }

      if (part.startsWith('\u0005')) {
        const idx = Number(part.slice(1, -1));
        const lemma = lemmaTokens[idx];
        if (lemma) {
          const w = ensureWord();
          if (!w.lemmas.includes(lemma)) w.lemmas.push(lemma);
          wordLockedByLex = true;
          inWtPhrase = false;
          pendingSpace = false;
        }
        continue;
      }

      if (part.startsWith('\u0001')) {
        if (showFootnotes) {
          const w = ensureWord();
          w.origParts.push(part);
        }
        continue;
      }

      if (RE_TRAILING_PUNCT_ONLY.test(part) && currentWord) {
        currentWord.origParts.push(renderStyledPiece(part, style));
        endedWithSpace = false;
        pendingSpace = false;
        continue;
      }

      if (RE_LEADING_PUNCT_ONLY.test(part)) {
        pendingPrefix.push(renderStyledPiece(part, style));
        endedWithSpace = false;
        continue;
      }

      const pieceHtml = renderStyledPiece(part, style);
      if (currentWord && inWtPhrase && !wordLockedByLex) {
        if (pendingSpace) {
          currentWord.origParts.push(' ');
          pendingSpace = false;
        }
        currentWord.origParts.push(pieceHtml);
        endedWithSpace = false;
      } else if (currentWord && !endedWithSpace && !wordLockedByLex) {
        currentWord.origParts.push(pieceHtml);
      } else {
        startNewWord(pieceHtml);
      }
    }
  };

  const walkNode = (node, style) => {
    if (!node) return;
    if (node.nodeType === 3) {
      processTextChunk(node.nodeValue || '', style);
      return;
    }
    if (node.nodeType !== 1) return;

    const tag = node.tagName;
    if (tag === 'BR') {
      items.push({ type: 'br' });
      currentWord = null;
      endedWithSpace = true;
      wordLockedByLex = false;
      inWtPhrase = false;
      pendingSpace = false;
      return;
    }

    if (node.classList && node.classList.contains('v-ref-tag')) {
      items.push({ type: 'raw', html: node.outerHTML });
      currentWord = null;
      endedWithSpace = true;
      wordLockedByLex = false;
      inWtPhrase = false;
      pendingSpace = false;
      return;
    }

    if (node.classList && node.classList.contains('v-indent')) {
      return;
    }

    const nextStyle = { ...style };
    if (tag === 'STRONG' || tag === 'B') {
      nextStyle.bold = true;
      if (node.classList && node.classList.contains('v-para-initial')) {
        nextStyle.paraInitial = true;
      }
    } else if (tag === 'EM' || tag === 'I') {
      nextStyle.italic = true;
    } else if (tag === 'U') {
      nextStyle.underline = true;
    } else if (node.classList) {
      if (node.classList.contains('v-red')) nextStyle.red = true;
      if (node.classList.contains('v-quote')) nextStyle.quote = true;
      if (node.classList.contains('v-nd')) nextStyle.nd = true;
    }

    for (const child of Array.from(node.childNodes)) {
      walkNode(child, nextStyle);
    }
  };

  for (const child of Array.from(tpl.content.childNodes)) {
    walkNode(child, {});
  }

  if (pendingPrefix.length && currentWord) {
    currentWord.origParts.push(...pendingPrefix);
    pendingPrefix = [];
  }

  const hasAnyLex = items.some(
    (it) => it.type === 'word' && (it.strongs.length || it.morphs.length || it.lemmas.length)
  );
  if (!hasAnyLex) return '';

  const cards = [];
  if (verseNum) {
    cards.push(`<span class="il-vnum">${verseNum}</span>`);
  }

  for (const it of items) {
    if (it.type === 'br') {
      cards.push('<span class="ws-line-break" style="flex-basis:100%;height:4px;" aria-hidden="true"></span>');
      continue;
    }
    if (it.type === 'raw') {
      cards.push(it.html);
      continue;
    }

    const origInner = it.origParts.join('') || '&middot;';
    const hasMorph = it.morphs.length > 0;
    const hasStrong = it.strongs.length > 0;
    const hasLemma = it.lemmas.length > 0;
    const layerCount = (hasMorph ? 1 : 0) + (hasStrong ? 1 : 0) + (hasLemma ? 1 : 0);

    const cardCls = layerCount >= 2
      ? 'ws-card is-boxed'
      : (layerCount === 1 ? 'ws-card is-unboxed' : 'ws-card is-plain');

    const lines = [];
    const origDirAttr = isRtl ? ' dir="rtl"' : '';
    lines.push(`<span class="ws-orig"${origDirAttr}>${origInner}</span>`);

    if (hasMorph) {
      const mHtml = it.morphs
        .map((mCode) => `<span class="v-morph ws-morph-tag" dir="ltr" data-morph="${escapeHtml(mCode)}">${escapeHtml(mCode)}</span>`)
        .join(' ');
      lines.push(`<span class="ws-row ws-morph-row" dir="ltr">${mHtml}</span>`);
    }

    if (hasStrong) {
      const sHtml = it.strongs
        .map((sCode) => `<span class="v-strong ws-strong-tag" dir="ltr" data-strong="${escapeHtml(sCode)}">${escapeHtml(sCode)}</span>`)
        .join('');
      lines.push(`<span class="ws-row ws-strong-row" dir="ltr">${sHtml}</span>`);
    }

    if (hasLemma) {
      const lHtml = it.lemmas
        .map((lem) => {
          const lDir = hasHebrewScript(lem) ? 'rtl' : 'ltr';
          return `<span class="ws-lemma-tag" dir="${lDir}" data-lemma-lookup="${escapeHtml(lem)}">${escapeHtml(lem)}</span>`;
        })
        .join(' ');
      lines.push(`<span class="ws-row ws-lemma-row">${lHtml}</span>`);
    }

    cards.push(`<span class="${cardCls}">${lines.join('')}</span>`);
  }

  const topNotesHtml = topNotes.length
    ? restoreFootnotes(topNotes.join(''), footnoteLabels, showFootnotes)
    : '';
  const dirStr = isRtl ? 'rtl' : 'ltr';
  const flowHtml = `<div class="il-block il-q-block ws-block"><div class="il-flow il-q-flow ws-flow" dir="${dirStr}">${cards.join('')}</div></div>`;

  return `${topNotesHtml}${flowHtml}`;
}

function formatStandardInlineHtml(rawSegment) {
  let safe = escapeHtml(rawSegment);

  // Referência embutida de módulos customizados (ex.: <VT>Gn 1:1<vt>, <NT>Mt 1:1<nt>, <OT>Gn 1:1<ot>)
  safe = safe.replace(
    /&lt;VT(?:\s+(?:(?!&gt;|&lt;).)*)?&gt;([\s\S]*?)&lt;\/?VT&gt;/gi,
    (_, inner) => {
      const refText = stripEscapedTags(inner);
      return refText ? `<span class="v-ref-tag">${refText}</span>` : '';
    }
  );

  safe = safe.replace(
    /&lt;(NT|OT)(?:\s+(?:(?!&gt;|&lt;).)*)?&gt;([\s\S]*?)&lt;\/?\1&gt;/gi,
    (full, _, inner) => {
      const refText = stripEscapedTags(inner);
      if (RE_SHORT_BIBLE_REF.test(refText)) {
        return `<span class="v-ref-tag">${refText}</span>`;
      }
      return inner;
    }
  );

  // Tags semânticas oficiais do MySword + <nd> (Nome Divino em versalete)
  safe = safe
    .replace(/&lt;nd&gt;/gi, '<span class="v-nd">')
    .replace(/&lt;\/nd&gt;/gi, '</span>')
    .replace(/&lt;FR&gt;/g, '<span class="v-red">')
    .replace(/&lt;\/?Fr&gt;|&lt;\/FR&gt;/g, '</span>')
    .replace(/&lt;FI&gt;/g, '<em class="v-italic">')
    .replace(/&lt;\/?Fi&gt;|&lt;\/FI&gt;/g, '</em>')
    .replace(/&lt;FO&gt;/g, '<span class="v-quote">')
    .replace(/&lt;\/?Fo&gt;|&lt;\/FO&gt;/g, '</span>')
    .replace(/&lt;FU&gt;/g, '<u>')
    .replace(/&lt;\/?Fu&gt;|&lt;\/FU&gt;/g, '</u>')
    .replace(/&lt;CM&gt;|&lt;CL&gt;|&lt;CI&gt;/gi, '<br>')
    .replace(/&lt;PI\d?&gt;|&lt;PF\d?&gt;/gi, '<br><span class="v-indent"></span>');

  // Tags HTML básicas usadas em módulos MySword
  safe = safe
    .replace(/&lt;br\s*\/?&gt;/gi, '<br>')
    .replace(/&lt;p(?:\s+(?:(?!&gt;|&lt;).)*)?&gt;/gi, '<br>')
    .replace(/&lt;\/p&gt;/gi, '')
    .replace(/&lt;div(?:\s+(?:(?!&gt;|&lt;).)*)?&gt;/gi, '<br>')
    .replace(/&lt;\/div&gt;/gi, '')
    .replace(/&lt;(?:b|strong)&gt;/gi, '<strong>')
    .replace(/&lt;\/(?:b|strong)&gt;/gi, '</strong>')
    .replace(/&lt;(?:i|em)&gt;/gi, '<em>')
    .replace(/&lt;\/(?:i|em)&gt;/gi, '</em>')
    .replace(/&lt;u&gt;/gi, '<u>')
    .replace(/&lt;\/u&gt;/gi, '</u>')
    .replace(/&lt;sup&gt;/gi, '<sup>')
    .replace(/&lt;\/sup&gt;/gi, '</sup>')
    .replace(/&lt;sub&gt;/gi, '<sub>')
    .replace(/&lt;\/sub&gt;/gi, '</sub>');

  // Remove qualquer tag customizada restante
  safe = safe.replace(
    /&lt;\/?[a-zA-Z][a-zA-Z0-9_:*.-]*(?:[\s=](?:(?!&gt;|&lt;).)*)?\/?&gt;/g,
    ''
  );

  const cleaned = decodeCommonEntities(safe)
    .replace(/\n+/g, '<br>')
    .replace(/(?:<br>\s*)+(<span class="v-ref-tag">)/g, ' $1')
    .replace(/(<br>\s*){3,}/g, '<br><br>')
    .replace(/^(?:<br>\s*)+/, '')
    .replace(/(<br>\s*)+$/, '')
    .trim();

  return applyPilcrowInitialBold(cleaned);
}

function extractLeadingSectionNotes(str) {
  const tokens = [];
  const cleaned = String(str || '').replace(/\u0002(\d+)\u0002/g, (m) => {
    tokens.push(m);
    return '';
  });
  return { tokens, cleaned };
}

function extractEmbeddedVerseRef(rawStr) {
  let footerRef = '';
  let cleaned = String(rawStr || '');

  cleaned = cleaned.replace(/<VT(?:\s+(?:(?!>|<).)*)?>([\s\S]*?)<\/?VT>/gi, (_, inner) => {
    const refText = stripTagsPlain(inner);
    if (refText && !footerRef) footerRef = refText;
    return '';
  });

  cleaned = cleaned.replace(/<(NT|OT)(?:\s+(?:(?!>|<).)*)?>([\s\S]*?)<\/?\1>/gi, (full, _, inner) => {
    const refText = stripTagsPlain(inner);
    if (RE_SHORT_BIBLE_REF.test(refText)) {
      if (!footerRef) footerRef = refText;
      return '';
    }
    return full;
  });

  return { cleaned, footerRef };
}

function renderMultiVersionBlocks(sections, { verseNum = null, footerRef = '', leadNotes = [], stackCtx = {} } = {}) {
  const rows = [];

  for (let i = 0; i < sections.length; i++) {
    const sec = sections[i];
    const cleanedRaw = String(sec.bodyRaw || '')
      .replace(/^(?:\s*<(?:br|hr)\s*\/?>\s*)+/gi, '')
      .replace(/(?:\s*<(?:br|hr)\s*\/?>\s*)+$/gi, '');
    const bodyHtml = formatStandardInlineHtml(cleanedRaw);
    if (!sec.label && !bodyHtml) continue;

    const isRtl = hasHebrewScript(bodyHtml);
    const hasLex = RE_ANY_WORD_LEX_TOKEN.test(bodyHtml);
    let contentHtml = '';

    if (hasLex) {
      const stacked = buildStackedStandardHtml(bodyHtml, {
        ...stackCtx,
        verseNum: null,
        isRtl
      });
      contentHtml = stacked || (isRtl ? `<span class="mv-text is-rtl" dir="rtl">${bodyHtml}</span>` : `<span class="mv-text" dir="ltr">${bodyHtml}</span>`);
    } else {
      contentHtml = isRtl
        ? `<span class="mv-text is-rtl" dir="rtl">${bodyHtml}</span>`
        : `<span class="mv-text" dir="ltr">${bodyHtml}</span>`;
    }

    const vnumCell = verseNum
      ? (rows.length === 0
          ? `<span class="il-vnum mv-vnum">${verseNum}</span>`
          : '<span class="mv-vnum-spacer" aria-hidden="true"></span>')
      : '';

    const colorIdx = rows.length % 7;
    const colorCls = `mv-c${colorIdx}`;
    const badgeHtml = sec.label
      ? `<span class="mv-badge ${colorCls}" dir="ltr">${escapeHtml(sec.label)}</span>`
      : '<span class="mv-badge-spacer" aria-hidden="true"></span>';

    const rowCls = [
      'mv-row',
      colorCls,
      isRtl ? 'is-rtl' : 'is-ltr',
      hasLex ? 'has-stacked-lex has-extra-info' : 'is-text-only'
    ].filter(Boolean).join(' ');

    rows.push(
      `<div class="${rowCls}">` +
        vnumCell +
        badgeHtml +
        `<div class="mv-body" dir="${isRtl ? 'rtl' : 'ltr'}">${contentHtml}</div>` +
      '</div>'
    );
  }

  if (!rows.length) return '';

  const stackCls = [
    'mv-stack',
    verseNum ? '' : 'mv-stack--no-vnum',
    rows.length > 1 ? 'is-multi' : ''
  ].filter(Boolean).join(' ');
  const footerHtml = footerRef
    ? `<div class="mv-footer"><span class="v-ref-tag">${escapeHtml(footerRef)}</span></div>`
    : '';
  const topNotesHtml = leadNotes.length ? leadNotes.join('') : '';

  return `${topNotesHtml}<div class="${stackCls}">${rows.join('')}${footerHtml}</div>`;
}

function formatParallelSeloHtml(rawText, stackCtx) {
  const refRes = extractEmbeddedVerseRef(rawText);
  const working = refRes.cleaned;

  const matches = [];
  RE_SELO_TAG.lastIndex = 0;
  let m;
  while ((m = RE_SELO_TAG.exec(working)) !== null) {
    matches.push({
      start: m.index,
      end: RE_SELO_TAG.lastIndex,
      label: stripTagsPlain(m[1])
    });
  }

  if (!matches.length) return '';

  const leadNotes = extractLeadingSectionNotes(working.slice(0, matches[0].start)).tokens;
  const sections = [];

  for (let i = 0; i < matches.length; i++) {
    const cur = matches[i];
    const nextStart = i + 1 < matches.length ? matches[i + 1].start : working.length;
    sections.push({
      label: cur.label,
      bodyRaw: working.slice(cur.end, nextStart)
    });
  }

  return renderMultiVersionBlocks(sections, {
    verseNum: stackCtx.verseNum,
    footerRef: refRes.footerRef,
    leadNotes,
    stackCtx
  });
}

function formatMultiVersionBadgeHtml(rawText, stackCtx) {
  if (RE_INTERLINEAR_Q.test(rawText)) return '';

  const refRes = extractEmbeddedVerseRef(rawText);
  const working = refRes.cleaned;

  const badgeRe = /<([A-Z][A-Z0-9_-]{1,9})(?:\s+[^>]*)?>\s*([^<>]{1,24}?)\s*(?:<\/([A-Za-z][A-Za-z0-9_-]{1,9})>|<([a-z][a-z0-9_-]{1,9})>)/g;
  const matches = [];
  let bm;

  while ((bm = badgeRe.exec(working)) !== null) {
    const tag = bm[1];
    const closeTag = (bm[3] || bm[4] || '').toUpperCase();
    if (closeTag !== tag) continue;
    if (RESERVED_MULTI_TAGS.has(tag)) continue;

    const label = stripTagsPlain(bm[2]);
    if (!label || !label.toUpperCase().startsWith(tag)) continue;

    matches.push({
      start: bm.index,
      end: badgeRe.lastIndex,
      label
    });
  }

  if (matches.length < 2) return '';

  const leadNotes = extractLeadingSectionNotes(working.slice(0, matches[0].start)).tokens;
  const sections = [];

  for (let i = 0; i < matches.length; i++) {
    const cur = matches[i];
    const nextStart = i + 1 < matches.length ? matches[i + 1].start : working.length;
    sections.push({
      label: cur.label,
      bodyRaw: working.slice(cur.end, nextStart)
    });
  }

  return renderMultiVersionBlocks(sections, {
    verseNum: stackCtx.verseNum,
    footerRef: refRes.footerRef,
    leadNotes,
    stackCtx
  });
}

export function formatMySwordScripture(rawText, options = {}) {
  const displayOpts = {
    showStrongs: Boolean(options.showStrongs),
    showMorph: Boolean(options.showMorph),
    showLemma: options.showLemma !== false,
    showTranslit: options.showTranslit !== false,
    showGloss: options.showGloss !== false,
    showLexCodes: options.showLexCodes !== false,
    showFootnotes: options.showFootnotes !== false
  };

  let text = decodeNumericEntities(String(rawText || '').replace(/\r\n/g, '\n'));

  // Remove blocos perigosos antes de qualquer conversão
  text = text.replace(/<(script|style|iframe)[\s\S]*?<\/\1>/gi, '');

  // 1. Extrai notas e comentários embutidos (<RF>...</Rf>) ANTES de <TS>
  const footnotes = [];
  const footnoteLabels = [];
  const studyNotesByIdx = new Map();

  text = text.replace(/<RF(\s+[^>]*)?>([\s\S]*?)<\/?Rf>/gi, (_, attrs, inner) => {
    const clean = stripTagsPlain(inner);
    if (!clean) return '';
    const idx = footnotes.length;
    const rawLabel = extractAttrLabel(attrs);
    const meta = classifyStudyNote({ rawLabel, fromHeading: false });
    const richHtml = formatStudyNoteHtml(decodeCommonEntities(inner));

    footnotes.push(clean);
    footnoteLabels.push(meta.label);
    studyNotesByIdx.set(idx, {
      idx,
      label: meta.label,
      rawLabel,
      category: meta.category,
      placement: meta.placement,
      order: meta.order,
      html: richHtml || `<p>${escapeHtml(clean)}</p>`,
      text: clean
    });
    return `\u0001${idx}\u0001`;
  });

  // 1b. Extrai referências/notas curtas embutidas em <a class="ref" href="r...">a</a> (ex.: NAA)
  text = text.replace(
    /(?:<sup>\s*)?(?:<i>\s*)?<a\b[^>]*\bhref\s*=\s*(?:"r([\s\S]*?)"|'r([\s\S]*?)')[^>]*>([\s\S]*?)<\/a>(?:\s*<\/i>)?(?:\s*<\/sup>)?/gi,
    (_, dblContent, sglContent, labelRaw) => {
      const rawContent = dblContent !== undefined ? dblContent : sglContent;
      const clean = stripTagsPlain(rawContent).replace(/^☰\s*/, '').trim();
      if (!clean) return '';
      const label = stripTagsPlain(labelRaw) || '*';
      const idx = footnotes.length;
      footnotes.push(clean);
      footnoteLabels.push(label);
      return `\u0001${idx}\u0001`;
    }
  );

  // 2. Extrai títulos de seção (<TS>...</Ts> ou <TS1>...</Ts>)
  const headings = [];
  text = text.replace(/<TS\d?>([\s\S]*?)<\/?Ts\d?>/gi, (_, inner) => {
    const embeddedTokens = [];
    const withoutTokens = String(inner || '').replace(/\u0001(\d+)\u0001/g, (__, idxStr) => {
      const idx = Number(idxStr);
      const note = studyNotesByIdx.get(idx);
      if (note) {
        const promoted = classifyStudyNote({ rawLabel: note.rawLabel || note.label, fromHeading: true });
        note.label = promoted.label;
        note.category = promoted.category;
        note.placement = promoted.placement;
        note.order = promoted.order;
        footnoteLabels[idx] = promoted.label;
        return '';
      }
      embeddedTokens.push(`\u0002${idxStr}\u0002`);
      return '';
    });

    const clean = stripTagsPlain(withoutTokens)
      .replace(/^(?:\|\||[|•·\-–—])+\s*/, '')
      .replace(/\s*(?:\|\||[|•·\-–—])+$/, '')
      .trim();
    if (clean && /[\p{L}\p{N}]/u.test(clean)) headings.push(clean);
    return embeddedTokens.join('');
  });

  // Remove do corpo do versículo os tokens que foram organizados na Barra do Capítulo ou Bandeja de Comentários
  if (studyNotesByIdx.size > 0) {
    text = text.replace(
      /(?:<sup\b[^>]*>\s*)?\u0001(\d+)\u0001(?:\s*<\/sup>)?/gi,
      (full, idxStr) => {
        const note = studyNotesByIdx.get(Number(idxStr));
        if (note && (note.placement === 'chapter' || note.placement === 'tray')) {
          return ' ';
        }
        return full;
      }
    );
    text = text
      .replace(/<sup\b[^>]*>\s*<\/sup>/gi, '')
      .replace(/\t+/g, ' ');
  }

  const studyNotes = Array.from(studyNotesByIdx.values())
    .filter((n) => n.placement === 'chapter' || n.placement === 'tray')
    .sort((a, b) => (a.order - b.order) || (a.idx - b.idx));

  // Regra exclusiva para o módulo "Bíblia UCRT"
  if (isBibliaUcrt(options.modulePath)) {
    const ucrtHtml = formatUcrtHtml(decodeCommonEntities(text), {
      ...options,
      ...displayOpts,
      footnotes,
      footnoteLabels
    });
    if (ucrtHtml) {
      return {
        html: restoreFootnotes(ucrtHtml, footnoteLabels, displayOpts.showFootnotes),
        headings,
        footnotes,
        studyNotes
      };
    }
  }

  // Regra exclusiva para o módulo "Bíblia Revelada Ômega"
  let omegaTrailingRef = '';
  if (isBibliaReveladaOmega(options.modulePath)) {
    const omegaRes = processBibliaReveladaOmega(text, options, footnotes, footnoteLabels);
    text = omegaRes.text;
    omegaTrailingRef = omegaRes.trailingRef;
  }

  // Módulos morfológicos completos tipo Tyndale TOTHT
  if (isTothtTaggedText(text)) {
    const tothtHtml = formatTothtHtml(decodeCommonEntities(text), options.verseNum, displayOpts);
    return {
      html: restoreFootnotes(tothtHtml, footnoteLabels, displayOpts.showFootnotes),
      headings,
      footnotes,
      studyNotes
    };
  }

  // Módulos BHS Enhanced / SHEBANQ / Interlinear Br / UnfoldingWord / VIMS / Bizantino Espanhol / OGNT / Siríaco
  if (isShebanqBhsText(text)) {
    const shebanqHtml = formatShebanqBhsHtml(decodeCommonEntities(text), options.verseNum, {
      ...displayOpts,
      footnotes,
      footnoteLabels
    });
    return {
      html: restoreFootnotes(shebanqHtml, footnoteLabels, displayOpts.showFootnotes),
      headings,
      footnotes,
      studyNotes
    };
  }

  // Módulos sintáticos OpenText.org
  if (isOpenTextLinguisticHtml(text)) {
    const otHtml = formatOpenTextHtml(decodeCommonEntities(text), {
      ...displayOpts,
      footnotes,
      footnoteLabels
    });
    if (otHtml) {
      return {
        html: restoreFootnotes(otHtml, footnoteLabels, displayOpts.showFootnotes),
        headings,
        footnotes,
        studyNotes
      };
    }
  }

  // Módulos interlineares reversos (<Q>INGLÊS<WG...><WT...><E><G>grego<g><e><q>)
  if (isReverseInterlinearQ(text)) {
    const revHtml = formatReverseInterlinearQHtml(decodeCommonEntities(text), options.verseNum, displayOpts);
    if (revHtml) {
      return {
        html: restoreFootnotes(revHtml, footnoteLabels, displayOpts.showFootnotes),
        headings,
        footnotes,
        studyNotes
      };
    }
  }

  // Remove referências cruzadas, marcadores de versículo (<v=N>) e tags customizadas com "="
  text = text
    .replace(/<RX(?:(?!>|<).)*>/gi, '')
    .replace(/<[A-Za-z0-9]{1,8}[#.]\d+[#.]\d+(?:[#.]\d+)*>/g, '')
    .replace(/<\/?[a-zA-Z][a-zA-Z0-9_:-]*=(?:(?!>|<).)*\/?>/g, '');

  // Captura ou remove códigos Strong simples e compostos (normalizando sufixo 's' ex.: <WG5316s>)
  const strongTokens = [];
  if (displayOpts.showStrongs) {
    text = text.replace(/<W([GH])(\d[^<>]*)>/gi, (_, lang, rest) => {
      const normalized = normalizeStrongCode(lang, rest);
      if (!normalized) return '';
      const idx = strongTokens.length;
      strongTokens.push(normalized);
      return ` \u0003${idx}\u0003`;
    });
  } else {
    text = text.replace(/<W[GH]\d[^<>]*>/gi, '');
  }

  // Captura Morfologia (<WT...>) e Lema embutido (l="...") de forma independente
  const morphTokens = [];
  const lemmaTokens = [];
  text = text.replace(/<WT([^<>]+)>/gi, (_, rawMorph) => {
    const src = String(rawMorph || '');
    let lemmaStr = '';
    const morphOnly = src
      .replace(/\s+l=(?:"([^"]*)"|'([^']*)')/gi, (__, dVal, sVal) => {
        const extracted = decodeCommonEntities(decodeNumericEntities(dVal ?? sVal ?? '')).trim();
        if (extracted && !lemmaStr) lemmaStr = extracted;
        return '';
      })
      .trim();

    const outTokens = [];
    if (displayOpts.showMorph && morphOnly) {
      const idx = morphTokens.length;
      morphTokens.push(morphOnly);
      outTokens.push(`\u0004${idx}\u0004`);
    }
    if (displayOpts.showLemma && lemmaStr) {
      const idx = lemmaTokens.length;
      lemmaTokens.push(lemmaStr);
      outTokens.push(`\u0005${idx}\u0005`);
    }
    return outTokens.length ? ` ${outTokens.join(' ')}` : '';
  });

  // Captura ou remove tags dedicadas de Lema (<WL...>)
  if (displayOpts.showLemma) {
    text = text.replace(/<WL([^<>]+)>/gi, (_, lem) => {
      const clean = String(lem || '').trim();
      if (!clean) return '';
      const idx = lemmaTokens.length;
      lemmaTokens.push(clean);
      return ` \u0005${idx}\u0005`;
    });
  } else {
    text = text.replace(/<WL[^<>]+>/gi, '');
  }

  // Preserva delimitador de palavra/expressão <wt> como marcador interno (\u0006)
  text = text.replace(/<wt>/gi, '\u0006');

  // Oculta marcadores Strong vazios (H, G sobrescritos, [H], [G]) sem perder os tokens capturados
  text = stripBareStrongPlaceholders(text);

  const stackCtx = {
    verseNum: options.verseNum,
    strongTokens,
    morphTokens,
    lemmaTokens,
    footnoteLabels,
    showFootnotes: displayOpts.showFootnotes
  };

  let safe = '';

  // 1. Módulos multi-versão com selos (<SELOACF>, <SELOKJF>, <SELON4>, etc.)
  RE_SELO_TAG.lastIndex = 0;
  if (RE_SELO_TAG.test(text)) {
    safe = formatParallelSeloHtml(text, stackCtx);
  } else if (isMultiSectionText(text) && !RE_INTERLINEAR_Q.test(text)) {
    // 2. Módulos multi-versão com badges inline (<ACF> ACF + </ACF>, <NAA> NAA </NAA>, <TM> TM </TM>)
    safe = formatMultiVersionBadgeHtml(text, stackCtx);
  } else if (isMultiSectionText(text) || isBilingualAncientText(text)) {
    const unwrapped = text.replace(/<a\b[^>]*>([\s\S]*?)<\/a>/gi, '$1');
    safe = formatInterlinearHtml(decodeCommonEntities(unwrapped), options.verseNum, displayOpts);
  } else {
    const inlineHtml = formatStandardInlineHtml(text);
    const isRtl = hasHebrewScript(inlineHtml);
    if (RE_ANY_WORD_LEX_TOKEN.test(inlineHtml)) {
      const stacked = buildStackedStandardHtml(inlineHtml, { ...stackCtx, isRtl });
      safe = stacked || (isRtl ? `<span class="v-rtl" dir="rtl">${inlineHtml}</span>` : inlineHtml);
    } else {
      safe = isRtl ? `<span class="v-rtl" dir="rtl">${inlineHtml}</span>` : inlineHtml;
    }
  }

  // Remove eventuais marcadores <wt> (\u0006) restantes quando Strong/Morph/Lema estão ocultos
  safe = safe.replace(/\u0006/g, '');

  // Restaura eventuais tokens restantes (ex.: provenientes de interlinear.js / interlinear-sup.js)
  safe = safe.replace(/\u0003(\d+)\u0003/g, (_, idxStr) => {
    const code = strongTokens[Number(idxStr)] || '';
    return code ? `<span class="v-strong" dir="ltr" data-strong="${escapeHtml(code)}">${escapeHtml(code)}</span>` : '';
  });

  safe = safe.replace(/\u0004(\d+)\u0004/g, (_, idxStr) => {
    const morph = morphTokens[Number(idxStr)] || '';
    return morph ? `<span class="v-morph" dir="ltr" data-morph="${escapeHtml(morph)}">${escapeHtml(morph)}</span>` : '';
  });

  safe = safe.replace(/\u0005(\d+)\u0005/g, (_, idxStr) => {
    const lem = lemmaTokens[Number(idxStr)] || '';
    if (!lem) return '';
    const lDir = hasHebrewScript(lem) ? 'rtl' : 'ltr';
    return `<span class="ws-lemma-tag" dir="${lDir}" data-lemma-lookup="${escapeHtml(lem)}">${escapeHtml(lem)}</span>`;
  });

  safe = restoreFootnotes(safe, footnoteLabels, displayOpts.showFootnotes);

  if (omegaTrailingRef) {
    safe += ` <span class="v-ref-tag" data-ref="${escapeHtml(omegaTrailingRef)}">${escapeHtml(omegaTrailingRef)}</span>`;
  }

  return {
    html: safe,
    headings,
    footnotes,
    studyNotes
  };
}

/**
 * Texto bruto (Scripture) de um versículo MySword, sem formatação.
 * Movido do verse-actions-menu no lote A20b (SQL fora da UI).
 * Entrada: caminho do módulo, livro, capítulo e versículo.
 * Saída: texto bruto ou '' quando o versículo não existe.
 * Erro de leitura propaga para quem chamou.
 */
export async function fetchMySwordVerseScriptureRaw(modulePath, book, chapter, verse) {
  const res = await nativeBridge.queryModule(
    modulePath,
    'SELECT Verse, Scripture FROM Bible WHERE Book = ? AND Chapter = ? AND Verse = ? LIMIT 1',
    [Number(book), Number(chapter), Number(verse)]
  );
  const rows = Array.isArray(res && res.rows) ? res.rows : [];
  if (!rows.length) return '';
  return String(getRowField(rows[0], 'scripture') || '');
}

export const myswordBibleAdapter = {
  formatId: 'mysword_bbl',
  resourceKind: 'bible',
  label: 'Bíblia MySword (.bbl.mybible)',
  extensions: ['.bbl.mybible'],

  async getAvailableBooks(modulePath) {
    const res = await nativeBridge.queryModule(
      modulePath,
      'SELECT DISTINCT Book FROM Bible ORDER BY Book ASC'
    );
    const rows = Array.isArray(res && res.rows) ? res.rows : [];
    return rows
      .map((r) => Number(getRowField(r, 'book')))
      .filter((n) => Number.isFinite(n) && n > 0);
  },

  async getChaptersForBook(modulePath, bookId) {
    const res = await nativeBridge.queryModule(
      modulePath,
      'SELECT DISTINCT Chapter FROM Bible WHERE Book = ? ORDER BY Chapter ASC',
      [Number(bookId)]
    );
    const rows = Array.isArray(res && res.rows) ? res.rows : [];
    return rows
      .map((r) => Number(getRowField(r, 'chapter')))
      .filter((n) => Number.isFinite(n) && n > 0);
  },

  async getChapterVerses(modulePath, bookId, chapter, options = {}) {
    const res = await nativeBridge.queryModule(
      modulePath,
      'SELECT Verse, Scripture FROM Bible WHERE Book = ? AND Chapter = ? ORDER BY Verse ASC',
      [Number(bookId), Number(chapter)]
    );
    const rows = Array.isArray(res && res.rows) ? res.rows : [];

    return rows.map((row) => {
      const verseNum = Number(getRowField(row, 'verse')) || 0;
      const raw = String(getRowField(row, 'scripture') || '');
      const parsed = formatMySwordScripture(raw, {
        ...options,
        modulePath,
        bookId: Number(bookId),
        chapter: Number(chapter),
        verseNum
      });
      return {
        book: Number(bookId),
        chapter: Number(chapter),
        verse: verseNum,
        raw,
        html: parsed.html,
        headings: parsed.headings,
        footnotes: parsed.footnotes,
        studyNotes: parsed.studyNotes
      };
    });
  }
};

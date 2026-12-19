/**
 * EXCLUSÃO PENDENTE (lote A22b, 19/12/2026): arquivo órfão confirmado —
 * 0 importadores ativos (estático, dinâmico e por string) no aplicativo.
 * A publicação por snapshot não exclui arquivo, então ele fica marcado
 * aqui e no registro do lote até haver rota de exclusão; não religar
 * nem importar sem o Fabio pedir. Só era importado pela Mesa Exegética órfã acima; sai junto com ela.
 */
/**
 * Motor de Inspeção de Palavras (Raio-X do Token), Ponte Linguística AT/NT
 * e consulta de acertos reais em dicionários compatíveis para a Bancada Exegética.
 */

import { store } from '../core/store.js';
import { nativeBridge } from '../bridge/native-bridge.js';
import { getAdapterForModule } from '../formats/format-registry.js';
import {
  myswordDictionaryAdapter,
  normalizeLookupTerm,
  normalizeDictSearchOptions
} from '../formats/mysword-dictionary.js';
import {
  extractFsCodeFromElement,
  normalizeFsCode,
  getFileNameFromPath
} from '../formats/fs-internal-lookup.js';
import {
  isUgntMorphCode,
  isBhsMorphCode,
  isAnyMorphCode,
  expandMorphologyLookupCandidates,
  buildUgntMorphFallbackHtml
} from '../formats/morph-mapper.js';
import { extractUnlinkedWordAtEvent } from './word-action-popover.js';
import {
  getModuleProfile,
  filterCompatibleDictionaries,
  sortDictionariesByPriority,
  resolveSupportBibleForBook
} from '../core/module-capabilities.js';

const RE_GREEK = /[\u0370-\u03FF\u1F00-\u1FFF]/;
const RE_HEBREW = /[\u0590-\u05FF\uFB1D-\uFB4F]/;

const entryCache = new Map();
const hitsCache = new Map();

function stripHebrewMarks(str) {
  return String(str || '').replace(/[\u0591-\u05C7]/g, '').trim();
}

function extractRows(res) {
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.rows)) return res.rows;
  if (res && Array.isArray(res.results)) return res.results;
  return [];
}

function isInternalDictModule(mod) {
  return Boolean(mod && (mod.isInternalDictionary || mod.resourceKind !== 'dictionary'));
}

function isStrongDictModule(mod) {
  if (!mod) return false;
  if (mod.hasStrongs) return true;
  const prof = getModuleProfile(mod);
  if (prof && Array.isArray(prof.keys) && (prof.keys.includes('strong_h') || prof.keys.includes('strong_g'))) {
    return true;
  }
  const hay = `${mod.abbr || ''} ${mod.title || ''} ${mod.fileName || ''}`.toLowerCase();
  return /\bstrongs?\b|\bsec\b/.test(hay);
}

function getWordKeyTypeForLanguage(lang) {
  if (lang === 'en') return 'word_en';
  if (lang === 'es') return 'word_es';
  return 'word_pt';
}

function buildToken({ keyType, kindLabel, value, display = '', moduleHint = '', lookupTerms = null }) {
  const cleanVal = String(value || '').trim();
  if (!cleanVal) return null;
  const terms = Array.isArray(lookupTerms) && lookupTerms.length
    ? Array.from(new Set(lookupTerms.map((t) => String(t || '').trim()).filter(Boolean)))
    : [cleanVal];

  return {
    id: `${keyType}::${cleanVal.toLowerCase()}`,
    keyType,
    kindLabel,
    value: cleanVal,
    display: display || cleanVal,
    moduleHint,
    lookupTerms: terms
  };
}

function pushUniqueToken(list, seen, tok) {
  if (!tok || seen.has(tok.id)) return;
  seen.add(tok.id);
  list.push(tok);
}

/**
 * Converte um termo digitado manualmente na barra de busca do dicionário em um token tipado.
 */
export function classifyManualQueryToken(rawTerm, defaultLang = 'pt') {
  const raw = String(rawTerm || '').trim();
  if (!raw) return null;

  const fsCode = normalizeFsCode(raw);
  if (fsCode) {
    return buildToken({
      keyType: 'fs',
      kindLabel: 'Fig. FS',
      value: fsCode,
      moduleHint: 'fs'
    });
  }

  const strongMatch = /^([GH])\s*0*(\d+[a-z]?)$/i.exec(raw);
  if (strongMatch) {
    const prefix = strongMatch[1].toUpperCase();
    const normalized = `${prefix}${strongMatch[2]}`;
    return buildToken({
      keyType: prefix === 'H' ? 'strong_h' : 'strong_g',
      kindLabel: prefix === 'H' ? 'Strong H' : 'Strong G',
      value: normalized,
      moduleHint: 'strong'
    });
  }

  if (isUgntMorphCode(raw)) {
    const clean = raw.replace(/^<WT/i, '').replace(/>$/i, '').replace(/·/g, '.').toUpperCase();
    return buildToken({
      keyType: 'morph_grk',
      kindLabel: 'Morf. GR',
      value: clean,
      moduleHint: 'morph',
      lookupTerms: expandMorphologyLookupCandidates(clean)
    });
  }

  if (isBhsMorphCode(raw)) {
    const clean = raw.replace(/^<WT/i, '').replace(/>$/i, '');
    return buildToken({
      keyType: 'morph_heb',
      kindLabel: 'Morf. HB',
      value: clean,
      moduleHint: 'morph',
      lookupTerms: expandMorphologyLookupCandidates(clean)
    });
  }

  if (isAnyMorphCode(raw)) {
    const clean = raw.replace(/^<WT/i, '').replace(/>$/i, '').trim();
    const isHeb = /^H/i.test(clean);
    return buildToken({
      keyType: isHeb ? 'morph_heb' : 'morph_grk',
      kindLabel: isHeb ? 'Morf. HB' : 'Morf. GR',
      value: clean,
      moduleHint: 'morph',
      lookupTerms: expandMorphologyLookupCandidates(clean)
    });
  }

  if (RE_HEBREW.test(raw)) {
    const stripped = stripHebrewMarks(raw);
    return buildToken({
      keyType: 'lemma_heb',
      kindLabel: 'Hebraico',
      value: raw,
      moduleHint: 'hebr',
      lookupTerms: stripped && stripped !== raw ? [raw, stripped] : [raw]
    });
  }

  if (RE_GREEK.test(raw)) {
    return buildToken({
      keyType: 'lemma_grk',
      kindLabel: 'Grego',
      value: raw,
      moduleHint: 'greek'
    });
  }

  if (/^\d{1,3}\.\d{1,3}[a-z]?$/i.test(raw)) {
    return buildToken({
      keyType: 'louw_nida',
      kindLabel: 'Louw-Nida',
      value: raw,
      moduleHint: 'louw'
    });
  }

  if (/^(?:TWOT\s*)?\d{1,4}[a-z]?$/i.test(raw)) {
    const numOnly = raw.replace(/^TWOT\s*/i, '').trim();
    return buildToken({
      keyType: 'twot',
      kindLabel: 'TWOT',
      value: numOnly,
      display: `TWOT ${numOnly}`,
      moduleHint: 'twot',
      lookupTerms: [numOnly, `TWOT ${numOnly}`]
    });
  }

  if (/^(?:H?GK)\s*0*\d+/i.test(raw)) {
    return buildToken({
      keyType: 'gk',
      kindLabel: 'GK/HGK',
      value: raw.toUpperCase(),
      moduleHint: 'gk'
    });
  }

  if (/^BDB\s*\d+/i.test(raw)) {
    return buildToken({
      keyType: 'bdb',
      kindLabel: 'BDB',
      value: raw.toUpperCase(),
      moduleHint: 'bdb'
    });
  }

  const keyType = getWordKeyTypeForLanguage(defaultLang);
  const labelMap = { word_pt: 'Pal. PT', word_en: 'Pal. EN', word_es: 'Pal. ES' };
  const clean = normalizeLookupTerm(raw) || raw;
  return buildToken({
    keyType,
    kindLabel: labelMap[keyType] || 'Palavra',
    value: clean,
    lookupTerms: clean !== raw ? [raw, clean] : [raw]
  });
}

function collectTokensFromNode(el, list, seen) {
  if (!el || el.nodeType !== 1) return;

  const strong = el.getAttribute('data-strong');
  if (strong) {
    const tok = classifyManualQueryToken(strong);
    if (tok) pushUniqueToken(list, seen, tok);
  }

  const morph = el.getAttribute('data-morph');
  if (morph) {
    const clean = morph.replace(/^<WT/i, '').replace(/>$/i, '').trim();
    const isHeb = isBhsMorphCode(clean) || /^H/i.test(clean);
    pushUniqueToken(list, seen, buildToken({
      keyType: isHeb ? 'morph_heb' : 'morph_grk',
      kindLabel: isHeb ? 'Morf. HB' : 'Morf. GR',
      value: clean,
      moduleHint: 'morph',
      lookupTerms: expandMorphologyLookupCandidates(clean)
    }));
  }

  const lemma = el.getAttribute('data-lemma-lookup') || el.getAttribute('data-lemma');
  if (lemma) {
    const cons = el.getAttribute('data-lemma-cons') || '';
    const isHeb = RE_HEBREW.test(lemma);
    const stripped = isHeb ? stripHebrewMarks(lemma) : '';
    const terms = [lemma];
    if (cons && cons !== lemma) terms.push(cons);
    if (stripped && stripped !== lemma) terms.push(stripped);
    pushUniqueToken(list, seen, buildToken({
      keyType: isHeb ? 'lemma_heb' : (RE_GREEK.test(lemma) ? 'lemma_grk' : 'word_en'),
      kindLabel: isHeb ? 'Lema HB' : (RE_GREEK.test(lemma) ? 'Lema GR' : 'Lema'),
      value: lemma,
      moduleHint: isHeb ? 'hebr' : '',
      lookupTerms: terms
    }));
  }

  const ln = el.getAttribute('data-ln');
  if (ln) {
    for (const part of String(ln).split(',').map((s) => s.trim()).filter(Boolean)) {
      pushUniqueToken(list, seen, buildToken({
        keyType: 'louw_nida',
        kindLabel: 'Louw-Nida',
        value: part,
        display: `LN ${part}`,
        moduleHint: 'louw'
      }));
    }
  }

  const twot = el.getAttribute('data-twot');
  if (twot) {
    const clean = String(twot).replace(/^TWOT\s*/i, '').trim();
    pushUniqueToken(list, seen, buildToken({
      keyType: 'twot',
      kindLabel: 'TWOT',
      value: clean,
      display: `TWOT ${clean}`,
      moduleHint: 'twot',
      lookupTerms: [clean, `TWOT ${clean}`]
    }));
  }

  const bdb = el.getAttribute('data-bdb');
  if (bdb) {
    pushUniqueToken(list, seen, buildToken({
      keyType: 'bdb',
      kindLabel: 'BDB',
      value: bdb,
      display: `BDB ${bdb}`,
      moduleHint: 'bdb'
    }));
  }

  const gk = el.getAttribute('data-gk') || el.getAttribute('data-hgk');
  if (gk) {
    pushUniqueToken(list, seen, buildToken({
      keyType: 'gk',
      kindLabel: 'GK/HGK',
      value: gk,
      moduleHint: 'gk'
    }));
  }

  const fsCode = extractFsCodeFromElement(el);
  if (fsCode) {
    pushUniqueToken(list, seen, buildToken({
      keyType: 'fs',
      kindLabel: 'Fig. FS',
      value: fsCode,
      moduleHint: 'fs'
    }));
  }
}

function collectTokensFromSubtree(rootEl, list, seen) {
  if (!rootEl) return;
  collectTokensFromNode(rootEl, list, seen);
  const tagged = rootEl.querySelectorAll(
    '[data-strong], [data-morph], [data-lemma-lookup], [data-lemma], [data-ln], [data-twot], [data-bdb], [data-gk], [data-hgk], [data-fs], [data-fl], [data-figure], fl'
  );
  for (const node of tagged) {
    collectTokensFromNode(node, list, seen);
  }
}

/**
 * Extrai todos os tokens (palavra superficial + códigos adjacentes ou do bloco interlinear)
 * a partir de um toque em um versículo na Bancada Exegética.
 */
export function extractExegesisTokensFromTap(ev, verseEl, {
  book = 1,
  chapter = 1,
  verse = 1,
  bibleLanguage = 'pt'
} = {}) {
  const tokens = [];
  const seen = new Set();
  const target = ev && ev.target;
  let primaryTokenId = '';
  let surfaceTitle = '';

  // 1. Se o toque caiu dentro de um cartão interlinear / SHEBANQ, captura todos os dados do bloco
  const wordBlock = target && typeof target.closest === 'function'
    ? target.closest('.il-word, .shb-morph')
    : null;

  if (wordBlock) {
    const origEl = wordBlock.querySelector('.shb-orig:not(.is-elided), .il-orig, .il-greek, .il-hebrew');
    const glossEl = wordBlock.querySelector('.shb-gloss:not(.is-empty), .il-gloss');
    const origTxt = origEl ? String(origEl.textContent || '').trim() : '';
    const glossTxt = glossEl ? String(glossEl.textContent || '').trim() : '';
    surfaceTitle = origTxt || glossTxt || '';

    collectTokensFromSubtree(wordBlock, tokens, seen);

    if (origTxt) {
      const origTok = classifyManualQueryToken(origTxt, bibleLanguage);
      if (origTok) pushUniqueToken(tokens, seen, origTok);
    }
    if (glossTxt && /[A-Za-zÀ-ÿ]{2,}/.test(glossTxt)) {
      const glossTok = classifyManualQueryToken(glossTxt, bibleLanguage);
      if (glossTok) pushUniqueToken(tokens, seen, glossTok);
    }
  }

  // 2. Se tocou diretamente em uma tag léxica (Strong, Morph, LN, TWOT, BDB, GK, FS, Lemma)
  const directTag = target && typeof target.closest === 'function'
    ? target.closest('[data-strong], [data-morph], [data-lemma-lookup], [data-ln], [data-twot], [data-bdb], [data-gk], [data-hgk], [data-fs], [data-fl], [data-figure], fl')
    : null;

  if (directTag) {
    const directList = [];
    const directSeen = new Set();
    collectTokensFromNode(directTag, directList, directSeen);
    if (directList.length) {
      primaryTokenId = directList[0].id;
      if (!surfaceTitle) surfaceTitle = directList[0].display;
      for (const t of directList) pushUniqueToken(tokens, seen, t);
    }

    // Coleta também tags irmãs imediatamente próximas (ex.: Strong + Morfologia da mesma palavra)
    if (!wordBlock) {
      let prev = directTag.previousSibling;
      let steps = 0;
      while (prev && steps < 3) {
        if (prev.nodeType === 1) {
          collectTokensFromNode(prev, tokens, seen);
          if (!surfaceTitle && !prev.matches('[data-strong],[data-morph],[data-ln],[data-twot],[data-bdb],[data-gk],[data-hgk]')) {
            const wTxt = String(prev.textContent || '').trim().split(/\s+/).pop() || '';
            if (wTxt.length >= 2) surfaceTitle = wTxt;
          }
        } else if (prev.nodeType === 3) {
          const txt = String(prev.textContent || '').trim();
          if (txt && !surfaceTitle) {
            const lastWord = txt.replace(/[.,;:!?()"'[\]]+$/g, '').split(/\s+/).pop() || '';
            if (lastWord.length >= 2) {
              surfaceTitle = lastWord;
              const surfTok = classifyManualQueryToken(lastWord, bibleLanguage);
              if (surfTok) pushUniqueToken(tokens, seen, surfTok);
            }
          }
          break;
        }
        prev = prev.previousSibling;
        steps++;
      }

      let next = directTag.nextElementSibling;
      let nSteps = 0;
      while (next && nSteps < 3 && next.matches('[data-strong],[data-morph],[data-ln],[data-twot],[data-bdb],[data-gk],[data-hgk]')) {
        collectTokensFromNode(next, tokens, seen);
        next = next.nextElementSibling;
        nSteps++;
      }
    }
  }

  // 3. Se tocou em uma palavra comum do texto do versículo
  if (!wordBlock && !directTag && verseEl) {
    const wordInfo = extractUnlinkedWordAtEvent(ev, verseEl);
    if (wordInfo && (wordInfo.word || wordInfo.cleanWord)) {
      const chosenWord = wordInfo.word || wordInfo.cleanWord;
      surfaceTitle = chosenWord;
      const wTok = classifyManualQueryToken(chosenWord, bibleLanguage);
      if (wTok) {
        if (wordInfo.cleanWord && wordInfo.cleanWord !== chosenWord && !wTok.lookupTerms.includes(wordInfo.cleanWord)) {
          wTok.lookupTerms.push(wordInfo.cleanWord);
        }
        pushUniqueToken(tokens, seen, wTok);
        primaryTokenId = wTok.id;
      }

      // Se a palavra tiver tags Strong/Morfologia logo após o nó de texto, captura também!
      if (wordInfo.textNode) {
        let sib = wordInfo.textNode.nextSibling;
        let hops = 0;
        while (sib && hops < 4) {
          if (sib.nodeType === 1) {
            if (sib.matches('[data-strong],[data-morph],[data-ln],[data-twot],[data-bdb],[data-gk],[data-hgk],[data-lemma-lookup]')) {
              collectTokensFromNode(sib, tokens, seen);
            } else {
              break;
            }
          } else if (sib.nodeType === 3 && String(sib.textContent || '').trim()) {
            break;
          }
          sib = sib.nextSibling;
          hops++;
        }
      }
    }
  }

  if (!primaryTokenId && tokens.length) {
    // Prioriza Strong ou Lema original como token ativo inicial quando existir junto da palavra
    const best =
      tokens.find((t) => t.keyType === 'strong_h' || t.keyType === 'strong_g') ||
      tokens.find((t) => t.keyType === 'lemma_heb' || t.keyType === 'lemma_grk') ||
      tokens.find((t) => t.keyType === 'twot' || t.keyType === 'louw_nida' || t.keyType === 'bdb') ||
      tokens[0];
    primaryTokenId = best.id;
  }

  return {
    book,
    chapter,
    verse,
    surfaceTitle: surfaceTitle || (tokens[0] ? tokens[0].display : ''),
    tokens,
    primaryTokenId
  };
}

/**
 * Extrai todos os tokens léxicos/morfológicos presentes no HTML completo de um versículo.
 */
export function extractVerseLexicalTokens(verseHtml, { bibleLanguage = 'pt' } = {}) {
  if (!verseHtml || typeof document === 'undefined') return [];
  const tmp = document.createElement('div');
  tmp.innerHTML = String(verseHtml || '');

  const tokens = [];
  const seen = new Set();
  collectTokensFromSubtree(tmp, tokens, seen);

  // Também coleta palavras hebraicas ou gregas em blocos originais caso não tenham data-lemma
  const origNodes = tmp.querySelectorAll('.shb-orig:not(.is-elided), .il-orig, .il-greek, .il-hebrew');
  for (const node of origNodes) {
    const txt = String(node.textContent || '').trim();
    if (txt && (RE_HEBREW.test(txt) || RE_GREEK.test(txt))) {
      const tok = classifyManualQueryToken(txt, bibleLanguage);
      if (tok) pushUniqueToken(tokens, seen, tok);
    }
  }

  return tokens.slice(0, 40);
}

/**
 * Ponte Automática: busca os códigos Strong/Morfologia/Lema do versículo atual
 * na Bíblia de apoio linguístico configurada para AT ou NT.
 */
export async function loadSupportTokensForVerse({
  book,
  chapter,
  verse,
  currentBiblePath = ''
} = {}) {
  const bibles = store.getBibles();
  const supportBible = resolveSupportBibleForBook(book, bibles, currentBiblePath);
  if (!supportBible) {
    return { supportBible: null, tokens: [], error: 'Nenhuma Bíblia de apoio com Strong ou morfologia configurada para este testamento.' };
  }

  const adapter = getAdapterForModule(supportBible);
  if (!adapter) {
    return { supportBible, tokens: [], error: 'Adaptador indisponível para a Bíblia de apoio.' };
  }

  try {
    const verses = await adapter.getChapterVerses(supportBible.path, Number(book), Number(chapter), {
      showStrongs: true,
      showMorph: true
    });
    const matched = (Array.isArray(verses) ? verses : []).find((v) => Number(v && v.verse) === Number(verse));
    if (!matched) {
      return { supportBible, tokens: [], error: 'Versículo não encontrado na Bíblia de apoio.' };
    }
    const prof = getModuleProfile(supportBible);
    const tokens = extractVerseLexicalTokens(matched.html || matched.text || '', {
      bibleLanguage: (prof && prof.language) || 'pt'
    });
    return {
      supportBible,
      tokens,
      error: tokens.length ? '' : 'A Bíblia de apoio selecionada não possui códigos embutidos neste versículo.'
    };
  } catch (err) {
    return {
      supportBible,
      tokens: [],
      error: (err && err.message) || 'Erro ao consultar a Bíblia de apoio.'
    };
  }
}

async function queryInternalDictEntry(modulePath, term) {
  const clean = String(term || '').trim();
  if (!clean) return null;
  const upper = clean.toUpperCase();
  try {
    const res = await nativeBridge.queryModule(
      modulePath,
      'SELECT word, data FROM dictionary WHERE UPPER(TRIM(word)) = ? LIMIT 1',
      [upper]
    );
    const rows = extractRows(res);
    if (!rows.length) return null;
    const row = rows[0];
    const html = String(row.data || row.DATA || '').trim();
    const word = String(row.word || row.WORD || clean).trim();
    if (!html) return null;
    return {
      word,
      html,
      raw: html,
      modulePath,
      sourceFileName: getFileNameFromPath(modulePath)
    };
  } catch (err) {
    return null;
  }
}

/**
 * Carrega o verbete de um token específico em um dicionário específico (com cache).
 */
export async function loadExegesisDictionaryEntry(mod, token) {
  if (!mod || !mod.path || !token) return null;

  const cacheKey = `${mod.path}::${token.id}`;
  if (entryCache.has(cacheKey)) {
    return entryCache.get(cacheKey);
  }

  const terms = Array.isArray(token.lookupTerms) && token.lookupTerms.length
    ? token.lookupTerms
    : [token.value];
  const isStrongToken = token.keyType === 'strong_h' || token.keyType === 'strong_g';
  const isStrongMod = isStrongDictModule(mod);
  const baseOpts = normalizeDictSearchOptions({
    moduleHint: token.moduleHint || ''
  });

  let foundEntry = null;

  if (isInternalDictModule(mod)) {
    for (const cand of terms) {
      const hit = await queryInternalDictEntry(mod.path, cand);
      if (hit) {
        foundEntry = hit;
        break;
      }
    }
  } else {
    for (const cand of terms) {
      try {
        const entry = await myswordDictionaryAdapter.getEntry(mod.path, cand, baseOpts);
        if (!entry) continue;
        const entryWord = String(entry.word || cand).trim();
        // Proteção contra falso positivo de número puro quando buscando código Strong em dicionário não-Strong
        if (isStrongToken && !isStrongMod && /^\d+[a-z]?$/i.test(entryWord)) {
          continue;
        }
        foundEntry = {
          ...entry,
          modulePath: mod.path,
          matchedTerm: cand
        };
        break;
      } catch (err) {
        // Segue para próximo candidato
      }
    }
  }

  entryCache.set(cacheKey, foundEntry);
  return foundEntry;
}

/**
 * Procura todos os dicionários compatíveis (ordenados por Prioridade) que realmente
 * possuem verbete para o token selecionado.
 */
export async function findExegesisDictionaryHits(token, {
  languageFilter = 'all',
  compatibleOnly = true,
  maxScan = 45,
  signal = null,
  onProgress = null
} = {}) {
  if (!token) return { hits: [], scannedCount: 0, syntheticEntry: null };

  const allDicts = store.getDictionaries();
  let pool = compatibleOnly
    ? filterCompatibleDictionaries(allDicts, token.keyType, { languageFilter })
    : sortDictionariesByPriority(
        allDicts.filter((d) => {
          if (languageFilter === 'all') return true;
          const p = getModuleProfile(d);
          return p && p.language === languageFilter;
        }),
        token.keyType
      );

  // Se o modo compatível não encontrou nenhum dicionário marcado (ex.: acervo ainda não escaneado),
  // faz fallback controlado para os primeiros dicionários do idioma filtrado para nunca travar o usuário.
  if (!pool.length && compatibleOnly && allDicts.length) {
    pool = sortDictionariesByPriority(
      allDicts.filter((d) => {
        if (languageFilter === 'all') return true;
        const p = getModuleProfile(d);
        return p && p.language === languageFilter;
      }),
      token.keyType
    ).slice(0, 18);
  }

  const limitedPool = pool.slice(0, maxScan);
  const hitsCacheKey = `${token.id}::${languageFilter}::${compatibleOnly ? '1' : '0'}::${limitedPool.map((m) => m.path).join('|')}`;
  if (hitsCache.has(hitsCacheKey)) {
    return hitsCache.get(hitsCacheKey);
  }

  const hits = [];
  const total = limitedPool.length;
  let done = 0;
  let cursor = 0;
  const concurrency = Math.max(1, Math.min(4, total));

  async function worker() {
    while (cursor < total) {
      if (signal && signal.aborted) return;
      const idx = cursor++;
      const mod = limitedPool[idx];
      if (!mod) continue;

      const entry = await loadExegesisDictionaryEntry(mod, token);
      if (signal && signal.aborted) return;

      if (entry) {
        hits.push({ idx, module: mod, entry });
      }
      done++;
      if (typeof onProgress === 'function') {
        const orderedSoFar = hits.slice().sort((a, b) => a.idx - b.idx);
        onProgress({ done, total, hits: orderedSoFar });
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  if (signal && signal.aborted) {
    return { hits: [], scannedCount: done, syntheticEntry: null };
  }

  const orderedHits = hits.sort((a, b) => a.idx - b.idx);

  let syntheticEntry = null;
  if (!orderedHits.length && token.keyType === 'morph_grk' && isUgntMorphCode(token.value)) {
    const morphHtml = buildUgntMorphFallbackHtml(token.value, expandMorphologyLookupCandidates(token.value));
    if (morphHtml) {
      syntheticEntry = {
        word: token.value,
        html: morphHtml,
        raw: '',
        modulePath: '',
        sourceFileName: 'Decodificador morfológico (UGNT)',
        isSyntheticMorph: true
      };
    }
  }

  const result = {
    hits: orderedHits,
    scannedCount: total,
    syntheticEntry
  };
  hitsCache.set(hitsCacheKey, result);
  return result;
}

export function clearExegesisInspectorCache() {
  entryCache.clear();
  hitsCache.clear();
}

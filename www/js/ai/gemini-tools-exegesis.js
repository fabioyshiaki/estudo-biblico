import { store } from '../core/store.js';
import { loadEbAppJson } from '../formats/ebapp.js';
import { getBookName, formatReference } from '../core/canon.js';
import { getAdapterForModule } from '../formats/format-registry.js';
import {
  myswordCommentaryAdapter,
  findCommentariesForPassage
} from '../formats/mysword-commentary.js';
import { myswordDictionaryAdapter } from '../formats/mysword-dictionary.js';
import {
  parseBibleReference,
  findDictionariesWithTerm,
  lookupExactAcrossDictionaries,
  searchAcrossDictionaries
} from '../formats/dictionary-lookup.js';
import {
  ensureXrefManifestLoaded,
  getXrefsForVerse,
  getChapterXrefsMap,
  getXrefDistribution,
  resolveXrefBatchTexts
} from '../formats/xref-service.js';
import {
  CANON_BOOK_GROUPS,
  analyzeBibleTextScope,
  getBookShortAbbr,
  normalizeWordKey
} from '../formats/analytics-service.js';
import { compareBibleScopes } from '../formats/compare-analytics.js';
import {
  analyzeWordCooccurrence,
  analyzeStrongTranslations
} from '../formats/cooccurrence-analytics.js';
import {
  analyzeBiblicalNumbers,
  analyzeRhetoricalQuestions
} from '../formats/numbers-questions-analytics.js';
import { getLiteraryDivisionsForBook, ensureLiteraryDivisionsLoaded } from '../formats/canon-literary-divisions.js';

let cachedPropheciesRaw = null;

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

export function stripHtmlToPlain(rawHtml, { keepStrongCodes = false } = {}) {
  let s = String(rawHtml || '').trim();
  if (!s) return '';

  if (keepStrongCodes) {
    s = s.replace(
      /<(?:span|a|button)\b[^>]*\bdata-strong="([^"]+)"[^>]*>[\s\S]*?<\/(?:span|a|button)>/gi,
      ' [$1] '
    );
  } else {
    s = s.replace(
      /<(?:span|a|button)\b[^>]*\bdata-(?:strong|morph|ln|bdb|twot|gk|hgk)\b[^>]*>[\s\S]*?<\/(?:span|a|button)>/gi,
      ''
    );
  }

  return decodeHtmlEntities(
    s
      .replace(/<button\b[^>]*class="[^"]*v-fn-btn[^"]*"[^>]*>[\s\S]*?<\/button>/gi, '')
      .replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|li|h[1-6]|tr)>/gi, '\n')
      .replace(/<[^>]*>/g, '')
  )
    .replace(/[ \t]+([,.;:!?])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function clipText(str, maxChars = 1800) {
  const s = String(str || '').trim();
  if (s.length <= maxChars) return s;
  return `${s.slice(0, Math.max(80, maxChars - 18)).trim()}… [truncado]`;
}

function getModuleLabel(mod) {
  if (!mod) return '';
  return mod.abbr || mod.title || mod.fileName || 'Módulo';
}

/**
 * Faz parsing flexível de referências: "Jo 1:1-5", "Rm 8:28", "Sl 23", "Gn 3:15", "Romanos", etc.
 */
export function parseFlexibleReference(rawRef) {
  const clean = String(rawRef || '').trim();
  if (!clean) return null;

  const base = parseBibleReference(clean);
  if (base && base.book >= 1 && base.book <= 66) {
    const hasVerseExplicit = /\d+\s*[:.]\s*\d+/.test(clean);
    const rangeMatch = /\d+\s*[:.]\s*(\d+)\s*[-–—]\s*(\d+)/.exec(clean);
    const startVerse = hasVerseExplicit ? base.verse : 1;
    const endVerse = rangeMatch ? Math.max(startVerse, Number(rangeMatch[2]) || startVerse) : startVerse;
    return {
      book: base.book,
      chapter: base.chapter,
      verse: startVerse,
      endVerse,
      isWholeChapter: !hasVerseExplicit,
      label: !hasVerseExplicit
        ? `${getBookName(base.book)} ${base.chapter}`
        : (endVerse > startVerse
            ? `${formatReference(base.book, base.chapter, startVerse)}-${endVerse}`
            : formatReference(base.book, base.chapter, startVerse))
    };
  }

  // Fallback: nome de livro puro (ex.: "Romanos", "Jo", "Apocalipse")
  const norm = normalizeWordKey(clean);
  for (let b = 1; b <= 66; b++) {
    if (normalizeWordKey(getBookName(b)) === norm || normalizeWordKey(getBookShortAbbr(b)) === norm) {
      return {
        book: b,
        chapter: 1,
        verse: 1,
        endVerse: 1,
        isWholeChapter: true,
        isBookOnly: true,
        label: getBookName(b)
      };
    }
  }
  return null;
}

function resolveBiblesSelection({ versoes = [], todas_versoes_principais = false, incluir_strong = false } = {}) {
  const all = store.getBibles();
  if (!all.length) return [];

  if (Array.isArray(versoes) && versoes.length) {
    const picked = [];
    for (const q of versoes) {
      const qn = normalizeWordKey(q);
      if (!qn) continue;
      const hit = all.find((m) =>
        normalizeWordKey(m.abbr) === qn ||
        normalizeWordKey(m.title).includes(qn) ||
        normalizeWordKey(m.fileName).includes(qn)
      );
      if (hit && !picked.some((p) => p.path === hit.path)) picked.push(hit);
    }
    if (picked.length) return picked.slice(0, 6);
  }

  if (todas_versoes_principais) {
    const active = store.getActiveBible();
    const rest = all.filter((m) => !active || m.path !== active.path);
    const list = active ? [active, ...rest] : rest;
    return list.slice(0, 5);
  }

  const active = store.getActiveBible() || all[0];
  if (incluir_strong && active && !active.hasStrongs) {
    const strongBible = all.find((m) => m.hasStrongs);
    if (strongBible) return [active, strongBible];
  }
  return active ? [active] : [];
}

// ==================== 1. BUSCAR PASSAGEM ====================

export async function execBuscarPassagem(args = {}) {
  const parsed = parseFlexibleReference(args.referencia);
  if (!parsed) {
    return { erro: `Referência bíblica não reconhecida: "${args.referencia || ''}".` };
  }

  const targetBibles = resolveBiblesSelection(args);
  if (!targetBibles.length) {
    return { erro: 'Nenhuma Bíblia instalada no aplicativo.' };
  }

  const keepStrong = Boolean(args.incluir_strong);
  const maxVersesPerVersion = parsed.isWholeChapter ? 40 : 25;
  const versoesOut = [];

  for (const bible of targetBibles) {
    const adapter = getAdapterForModule(bible);
    if (!adapter) continue;
    try {
      const rawVerses = await adapter.getChapterVerses(bible.path, parsed.book, parsed.chapter, {
        showStrongs: keepStrong,
        showMorph: keepStrong
      });
      const list = Array.isArray(rawVerses) ? rawVerses : [];
      const filtered = parsed.isWholeChapter
        ? list
        : list.filter((v) => {
            const vn = Number(v && v.verse) || 0;
            return vn >= parsed.verse && vn <= parsed.endVerse;
          });

      const versesOut = filtered.slice(0, maxVersesPerVersion).map((v) => ({
        v: Number(v.verse),
        texto: stripHtmlToPlain(v.html || v.text, { keepStrongCodes: keepStrong })
      }));

      versoesOut.push({
        modulo: getModuleLabel(bible),
        titulo: bible.title || getModuleLabel(bible),
        possui_strong: Boolean(bible.hasStrongs),
        versiculos: versesOut,
        truncado: filtered.length > maxVersesPerVersion ? filtered.length - maxVersesPerVersion : 0
      });
    } catch (err) {
      versoesOut.push({
        modulo: getModuleLabel(bible),
        erro: err && err.message ? err.message : 'Falha ao ler capítulo.'
      });
    }
  }

  return {
    referencia: parsed.label,
    livro_id: parsed.book,
    capitulo: parsed.chapter,
    versiculo_inicial: parsed.verse,
    versiculo_final: parsed.isWholeChapter ? null : parsed.endVerse,
    traducoes: versoesOut
  };
}

// ==================== 2. CONSULTAR COMENTÁRIOS ====================

export async function execConsultarComentarios(args = {}, { signal = null } = {}) {
  const parsed = parseFlexibleReference(args.referencia);
  if (!parsed) {
    return { erro: `Referência não reconhecida: "${args.referencia || ''}".` };
  }

  const allCmts = store.getCommentaries();
  if (!allCmts.length) {
    return { referencia: parsed.label, total_instalados: 0, aviso: 'Nenhum comentário bíblico (.cmt.mybible) instalado no aplicativo.', comentarios: [] };
  }

  let pool = allCmts;
  if (Array.isArray(args.modulos) && args.modulos.length) {
    const wanted = args.modulos.map((m) => normalizeWordKey(m)).filter(Boolean);
    const filtered = allCmts.filter((c) => {
      const hay = normalizeWordKey(`${c.abbr || ''} ${c.title || ''} ${c.fileName || ''}`);
      return wanted.some((w) => hay.includes(w));
    });
    if (filtered.length) pool = filtered;
  }

  const limit = Math.max(1, Math.min(8, Number(args.limite) || 5));
  const matches = await findCommentariesForPassage(pool, parsed.book, parsed.chapter, parsed.verse, { signal });
  const chosen = (Array.isArray(matches) ? matches : []).slice(0, limit);

  const comentarios = [];
  for (const hit of chosen) {
    if (signal && signal.aborted) break;
    const mod = hit.module;
    try {
      const entries = await myswordCommentaryAdapter.getEntriesForPassage(
        mod.path,
        parsed.book,
        parsed.chapter,
        parsed.verse
      );
      const combinedText = (entries || [])
        .slice(0, 3)
        .map((e) => `[${e.label}] ${stripHtmlToPlain(e.html || e.raw)}`)
        .join('\n\n');

      let introText = '';
      if (args.incluir_intro_livro) {
        const intro = await myswordCommentaryAdapter.getBookIntro(mod.path, parsed.book).catch(() => null);
        if (intro) introText = clipText(stripHtmlToPlain(intro.html || intro.raw), 900);
      }

      if (combinedText) {
        comentarios.push({
          modulo: getModuleLabel(mod),
          titulo_completo: mod.title || getModuleLabel(mod),
          escopo: hit.label || hit.badge || '',
          texto: clipText(combinedText, 2200),
          ...(introText ? { introducao_livro: introText } : {})
        });
      }
    } catch (err) {
      // ignora módulo com erro pontual
    }
  }

  return {
    referencia: parsed.label,
    total_instalados: allCmts.length,
    total_com_entrada: matches ? matches.length : 0,
    comentarios
  };
}

// ==================== 3. CONSULTAR DICIONÁRIO ====================

export async function execConsultarDicionario(args = {}, { signal = null } = {}) {
  const termo = String(args.termo || '').trim();
  if (!termo) return { erro: 'Informe um termo ou código Strong para consultar.' };

  const dicts = store.getDictionaries();
  if (!dicts.length) {
    return { termo, total_instalados: 0, aviso: 'Nenhum dicionário ou léxico instalado no aplicativo.', verbetes: [] };
  }

  const hint = args.tipo_dicionario && args.tipo_dicionario !== 'auto' ? args.tipo_dicionario : '';
  const limit = Math.max(1, Math.min(8, Number(args.limite) || 4));
  const verbetes = [];
  const seenPaths = new Set();

  // 1. Consulta rápida pelo índice nativo (ou varredura) para encontrar múltiplos dicionários
  const presence = await findDictionariesWithTerm(dicts, termo, {
    moduleHint: hint,
    signal
  }).catch(() => []);

  for (const hit of (Array.isArray(presence) ? presence : []).slice(0, limit)) {
    if (signal && signal.aborted) break;
    const mod = hit.module;
    if (!mod || seenPaths.has(mod.path)) continue;
    try {
      const entry = await myswordDictionaryAdapter.getEntry(mod.path, hit.word || termo, {});
      if (entry && (entry.html || entry.raw)) {
        seenPaths.add(mod.path);
        verbetes.push({
          dicionario: getModuleLabel(mod),
          titulo_completo: mod.title || getModuleLabel(mod),
          verbete: entry.word || hit.word || termo,
          texto: clipText(stripHtmlToPlain(entry.html || entry.raw), 2000)
        });
      }
    } catch (err) {
      // tenta próximo
    }
  }

  // 2. Fallback: busca exata ranqueada
  if (!verbetes.length) {
    const exact = await lookupExactAcrossDictionaries(dicts, termo, {
      moduleHint: hint,
      signal
    }).catch(() => null);
    if (exact && exact.entry) {
      verbetes.push({
        dicionario: getModuleLabel(exact.module),
        titulo_completo: exact.module.title || getModuleLabel(exact.module),
        verbete: exact.entry.word || termo,
        texto: clipText(stripHtmlToPlain(exact.entry.html || exact.entry.raw), 2200)
      });
    }
  }

  // 3. Fallback: pesquisa textual nos dicionários
  if (!verbetes.length) {
    const hits = await searchAcrossDictionaries(dicts, termo, {
      moduleHint: hint,
      maxTotal: limit * 2,
      signal
    }).catch(() => []);
    for (const h of (hits || []).slice(0, limit)) {
      verbetes.push({
        dicionario: getModuleLabel(h.module),
        verbete: h.word,
        trecho: clipText(h.snippet || '', 500)
      });
    }
  }

  return {
    termo,
    total_dicionarios_instalados: dicts.length,
    encontrados: verbetes.length,
    verbetes
  };
}

// ==================== 4. REFERÊNCIAS CRUZADAS (OPENBIBLE) ====================

export async function execConsultarReferenciasCruzadas(args = {}) {
  const parsed = parseFlexibleReference(args.referencia);
  if (!parsed) return { erro: `Referência não reconhecida: "${args.referencia || ''}".` };

  const ready = await ensureXrefManifestLoaded();
  if (!ready) return { erro: 'Base de referências cruzadas indisponível neste APK.' };

  const limit = Math.max(5, Math.min(30, Number(args.limite) || 15));
  let list = [];

  if (parsed.isWholeChapter) {
    const chapMap = await getChapterXrefsMap(parsed.book, parsed.chapter);
    const merged = [];
    for (const [vNum, xList] of chapMap.entries()) {
      for (const x of xList) {
        merged.push({ ...x, originVerse: vNum });
      }
    }
    merged.sort((a, b) => (b.votes || 0) - (a.votes || 0));
    list = merged;
  } else {
    list = await getXrefsForVerse(parsed.book, parsed.chapter, parsed.verse);
  }

  const destTest = String(args.destino_testamento || 'todos').toUpperCase();
  if (destTest === 'AT' || destTest === 'NT') {
    list = list.filter((x) => x.testament === destTest);
  }

  const dist = getXrefDistribution(list);
  const topList = list.slice(0, limit);

  let textsMap = null;
  if (args.incluir_texto && topList.length) {
    textsMap = await resolveXrefBatchTexts(topList.slice(0, 10), { maxVerses: 3 });
  }

  return {
    origem: parsed.label,
    total_conexoes: dist.total,
    distribuicao_testamentos: { AT: dist.otCount, NT: dist.ntCount },
    top_livros_conectados: dist.books
      .slice()
      .sort((a, b) => b.count - a.count)
      .slice(0, 12)
      .map((b) => ({ livro: b.name, sigla: b.abbr, testamento: b.testament, conexoes: b.count })),
    conexoes: topList.map((x) => {
      const txtRec = textsMap ? textsMap.get(x.key) : null;
      return {
        ...(x.originVerse ? { versiculo_origem: x.originVerse } : {}),
        referencia: x.label,
        livro: x.bookName,
        testamento: x.testament,
        votos: x.votes,
        ...(txtRec && txtRec.verses && txtRec.verses.length
          ? { texto: txtRec.verses.map((v) => `${v.verse}: ${v.text}`).join(' '), traducao: txtRec.bibleLabel }
          : {})
      };
    })
  };
}

// ==================== 5. EXECUTAR ANÁLISE DO ESTÚDIO VISUAL ====================

function parseScopeForStudio(rawScope) {
  const s = String(rawScope || '').trim();
  const norm = normalizeWordKey(s);

  const grpHit = CANON_BOOK_GROUPS.find(
    (g) => g.id === norm || normalizeWordKey(g.label) === norm
  );
  if (grpHit) return { type: 'group', groupId: grpHit.id };

  const aliases = {
    biblia: 'all', toda: 'all', at: 'ot', nt: 'nt',
    evangelhos: 'gospels', sinoticos: 'synoptics', paulinas: 'pauline', pentateuco: 'pentateuch'
  };
  if (aliases[norm]) return { type: 'group', groupId: aliases[norm] };

  const parsed = parseFlexibleReference(s);
  if (parsed) {
    if (!parsed.isBookOnly && /\d/.test(s)) {
      return { type: 'chapter', book: parsed.book, chapter: parsed.chapter };
    }
    return { type: 'book', book: parsed.book };
  }

  const st = store.getState();
  return { type: 'book', book: Number(st.book) || 1 };
}

export async function execAnaliseEstudio(args = {}, { signal = null } = {}) {
  const tipo = String(args.tipo || '').trim();
  const scopeA = parseScopeForStudio(args.escopo_a);
  const limit = Math.max(5, Math.min(40, Number(args.limite) || 20));

  if (tipo === 'estrutura_literaria') {
    const bookId = scopeA.book || (store.getState().book || 1);
    await ensureLiteraryDivisionsLoaded();
    const lit = getLiteraryDivisionsForBook(bookId);
    if (!lit) return { erro: 'Estrutura literária indisponível: falta o módulo ConteudoVisual.ebapp em EstudoBiblico/Modulos/Aplicacoes/.' };
    return {
      livro: getBookName(bookId),
      arquitetura: lit.structure,
      divisoes: lit.sections.map((s) => ({
        intervalo: s.range,
        forma_literaria: s.formLabel,
        titulo: s.title,
        resumo: s.summary
      }))
    };
  }

  const bible = store.getActiveBible();
  if (!bible) return { erro: 'Nenhuma Bíblia ativa para executar análise estatística.' };

  if (tipo === 'frequencia_palavras') {
    const res = await analyzeBibleTextScope({
      bible, scope: scopeA, mode: 'words', filterStopwords: true, thematicFocus: true,
      maxWords: limit, signal
    });
    return {
      motor: 'analytics-service',
      biblia: res.bibleLabel,
      escopo: res.scopeLabel,
      total_capitulos: res.totalChapters,
      total_versiculos: res.totalVerses,
      palavras_unicas: res.uniqueTokens,
      top_palavras: (res.words || []).slice(0, limit).map((w) => ({
        palavra: w.label,
        ocorrencias: w.count,
        versiculos: w.verseCount
      }))
    };
  }

  if (tipo === 'comparar_escopos') {
    const scopeB = parseScopeForStudio(args.escopo_b || 'nt');
    const res = await compareBibleScopes({
      bible, scopeA, scopeB, mode: 'words', filterStopwords: true, thematicFocus: true, signal
    });
    return {
      motor: 'compare-analytics (TF-IDF)',
      biblia: res.bibleLabel,
      lado_a: { escopo: res.sideA.scopeLabel, palavras: res.sideA.totalTokens },
      lado_b: { escopo: res.sideB.scopeLabel, palavras: res.sideB.totalTokens },
      similaridade_jaccard_pct: res.jaccardPct,
      distintivas_a: (res.distinctiveA || []).slice(0, limit).map((w) => ({ palavra: w.label, countA: w.countA, countB: w.countB, score: w.score })),
      distintivas_b: (res.distinctiveB || []).slice(0, limit).map((w) => ({ palavra: w.label, countA: w.countA, countB: w.countB, score: w.score })),
      compartilhadas: (res.shared || []).slice(0, 12).map((w) => ({ palavra: w.label, countA: w.countA, countB: w.countB }))
    };
  }

  if (tipo === 'coocorrencia') {
    const res = await analyzeWordCooccurrence({
      bible,
      term: args.termo || 'graça',
      scope: scopeA.type === 'chapter' ? { type: 'book', book: scopeA.book } : scopeA,
      windowRadius: 2,
      maxNeighbors: limit,
      signal
    });
    return {
      motor: 'cooccurrence-analytics',
      biblia: res.bibleLabel,
      escopo: res.scopeLabel,
      ancora: res.centerTerm,
      versiculos_ancora: res.anchorVerseCount,
      conexoes: (res.neighbors || []).slice(0, limit).map((n) => ({
        palavra: n.label,
        encontros: n.count,
        afinidade_pct: n.affinityPct,
        exemplos: (n.samples || []).slice(0, 2).map((s) => s.shortRef)
      }))
    };
  }

  if (tipo === 'traducoes_strong') {
    const res = await analyzeStrongTranslations({
      bible,
      strongCode: args.termo || 'G5485',
      scope: scopeA.type === 'chapter' ? { type: 'book', book: scopeA.book } : scopeA,
      signal
    });
    return {
      motor: 'cooccurrence-analytics (Strong)',
      biblia: res.bibleLabel,
      escopo: res.scopeLabel,
      codigo_strong: res.strongCode,
      ocorrencias: res.totalHits,
      versiculos: res.verseHits,
      traducoes: (res.translations || []).slice(0, limit).map((t) => ({
        forma: t.label,
        ocorrencias: t.count,
        percentual: t.sharePct,
        exemplos: (t.samples || []).slice(0, 3).map((s) => s.ref)
      }))
    };
  }

  if (tipo === 'numeros_biblicos') {
    const res = await analyzeBiblicalNumbers({
      bible,
      scope: scopeA.type === 'chapter' ? { type: 'book', book: scopeA.book } : scopeA,
      includeOrdinals: true,
      includeFractions: true,
      signal
    });
    return {
      motor: 'numbers-questions-analytics',
      biblia: res.bibleLabel,
      escopo: res.scopeLabel,
      ocorrencias_totais: res.totalNumberHits,
      numerais_unicos: res.uniqueNumbersCount,
      top_numerais: (res.numbers || []).slice(0, limit).map((n) => ({
        numero: n.label,
        tipo: n.kind,
        ocorrencias: n.count,
        versiculos: n.verseCount,
        simbolismo: n.meaning || ''
      }))
    };
  }

  if (tipo === 'perguntas_retoricas') {
    const res = await analyzeRhetoricalQuestions({
      bible,
      scope: scopeA.type === 'chapter' ? { type: 'book', book: scopeA.book } : scopeA,
      signal
    });
    return {
      motor: 'numbers-questions-analytics (Perguntas)',
      biblia: res.bibleLabel,
      escopo: res.scopeLabel,
      total_perguntas: res.totalQuestions,
      media_por_capitulo: res.questionsPerChapter,
      pico: res.peakUnit,
      categorias: res.categories,
      amostra_perguntas: (res.questions || []).slice(0, limit).map((q) => ({
        ref: q.ref,
        tipo: q.categoryLabel,
        texto: q.text
      }))
    };
  }

  return { erro: `Tipo de análise desconhecido: "${tipo}".` };
}

// ==================== 6. CONSULTAR PROFECIAS PAYNE ====================

async function ensurePropheciesRaw() {
  if (cachedPropheciesRaw) return cachedPropheciesRaw;
  try {
    const json = await loadEbAppJson('profecias', 'dados');
    const arr = Array.isArray(json) ? json : (Array.isArray(json && json.profecias) ? json.profecias : null);
    if (arr && arr.length) {
      cachedPropheciesRaw = arr;
      return arr;
    }
  } catch (err) { /* módulo não instalado */ }
  return [];
}

export async function execConsultarProfeciasPayne(args = {}) {
  const all = await ensurePropheciesRaw();
  if (!all.length) {
    return { erro: 'Módulo das Profecias (Profecias_PT_ARC.ebapp) não instalado no tablet, em EstudoBiblico/Modulos/Aplicacoes/.' };
  }

  const rawQ = String(args.consulta || '').trim();
  const parsedRef = parseFlexibleReference(rawQ);
  const normQ = normalizeWordKey(rawQ);
  const tokens = normQ.split(/\s+/).filter((t) => t.length >= 2);
  const statusFilter = args.status && args.status !== 'todos' ? args.status : '';
  const limit = Math.max(1, Math.min(20, Number(args.limite) || 8));

  const scored = [];
  for (const p of all) {
    if (statusFilter && p.status !== statusFilter && (!p.original || p.original.status !== statusFilter)) continue;
    const hay = normalizeWordKey(
      `${p.ref || ''} ${p.book || ''} ${p.category || ''} ${p.sub || ''} ${p.prophet || ''} ${p.desc || ''} ${p.text || ''} ${p.payneRef || ''} ${(Array.isArray(p.keywords) ? p.keywords.join(' ') : '')} ${p.original ? `${p.original.ref || ''} ${p.original.book || ''} ${p.original.category || ''} ${p.original.sub || ''} ${p.original.prophet || ''} ${p.original.desc || ''} ${(Array.isArray(p.original.keywords) ? p.original.keywords.join(' ') : '')}` : ''}`
    );

    let score = 0;
    if (parsedRef) {
      const refNumMatch = String(p.ref || '').match(/(\d+):(\d+)/);
      const bookEnMatch = normalizeWordKey(p.book || '');
      const bookPt = normalizeWordKey(getBookName(parsedRef.book));
      if (refNumMatch && Number(refNumMatch[1]) === parsedRef.chapter && Number(refNumMatch[2]) === parsedRef.verse) {
        score += 50;
      }
      if (bookEnMatch && (bookPt.slice(0, 4) === bookEnMatch.slice(0, 4))) {
        score += 20;
      }
    }

    if (tokens.length && tokens.every((t) => hay.includes(t))) {
      score += 40;
    } else if (tokens.length) {
      const hits = tokens.filter((t) => hay.includes(t)).length;
      if (hits > 0) score += hits * 10;
    }

    if (score > 0) scored.push({ p, score });
  }

  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, limit).map(({ p }) => ({
    id: p.id,
    ref: p.ref,
    livro: p.book,
    status: p.status,
    categoria: p.category,
    subtema: p.sub || '',
    profeta: p.prophet || '',
    data: p.dateGiven || '',
    confianca: p.confidence ?? null,
    payneRef: p.payneRef || '',
    descricao: p.desc || '',
    texto_arc: p.text || '',
    cumprimentos: Array.isArray(p.fulfillmentRefs) ? p.fulfillmentRefs : [],
    termo_original: p.hebrewKey || '',
    arqueologia: p.archaeology || '',
    nota_academica: p.scholarship || '',
    quatro_visoes: p.fourViews || null,
    tradicoes: p.traditions || null
  }));

  return {
    fonte: 'Catálogo Payne traduzido pt-BR, padrão ARC (módulo Profecias_PT_ARC.ebapp)',
    consulta: rawQ,
    total_base: all.length,
    total_encontradas: scored.length,
    profecias: top
  };
}

// ==================== 7. PESQUISA WEB ABERTA GRATUITA (WIKIPEDIA PT/EN) ====================

async function searchWikipediaLang(lang, query, limit, signal) {
  const searchUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=${limit}&utf8=1&format=json&origin=*`;
  const res = await fetch(searchUrl, { signal });
  if (!res.ok) return [];
  const data = await res.json();
  const hits = (data && data.query && Array.isArray(data.query.search)) ? data.query.search : [];
  if (!hits.length) return [];

  const pageIds = hits.map((h) => h.pageid).filter(Boolean).join('|');
  const extractUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&prop=extracts&exintro=1&explaintext=1&exchars=950&pageids=${pageIds}&format=json&origin=*`;
  const exRes = await fetch(extractUrl, { signal }).catch(() => null);
  const exJson = exRes && exRes.ok ? await exRes.json().catch(() => null) : null;
  const pagesObj = (exJson && exJson.query && exJson.query.pages) ? exJson.query.pages : {};

  return hits.map((h) => {
    const page = pagesObj[String(h.pageid)] || {};
    return {
      idioma: lang.toUpperCase(),
      titulo: h.title,
      url: `https://${lang}.wikipedia.org/?curid=${h.pageid}`,
      resumo: clipText(page.extract || stripHtmlToPlain(h.snippet || ''), 900)
    };
  });
}

export async function execPesquisarWebAberta(args = {}, { signal = null } = {}) {
  const query = String(args.consulta || '').trim();
  if (!query) return { erro: 'Informe uma consulta para pesquisa aberta.' };

  const idioma = args.idioma || 'ambos';
  const limit = Math.max(1, Math.min(5, Number(args.limite) || 3));
  const langs = idioma === 'pt' ? ['pt'] : (idioma === 'en' ? ['en'] : ['pt', 'en']);

  try {
    const resultsPerLang = await Promise.all(
      langs.map((lg) => searchWikipediaLang(lg, query, Math.ceil(limit / langs.length) + 1, signal).catch(() => []))
    );
    const merged = resultsPerLang.flat().slice(0, limit);
    return {
      fonte_externa: 'Wikipedia API Aberta (gratuita)',
      consulta: query,
      resultados: merged
    };
  } catch (err) {
    return {
      erro: 'Sem conexão com a internet para consultar fontes externas abertas.',
      consulta: query
    };
  }
}

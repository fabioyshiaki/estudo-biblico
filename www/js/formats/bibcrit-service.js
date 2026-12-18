/**
 * BibCrit — Colação Crítica em português (módulo BibCrit_PT_ARC.ebapp),
 * ponto 11, item 1 (Fabio, 18/12/2026). A parte que estava em inglês
 * (títulos, resumos e notas das análises) foi traduzida offline pt-BR
 * no padrão ARC e o aplicativo lê só do módulo: sem tradução em tempo
 * de execução para este conteúdo e sem depender do bibcrit.db antigo.
 * Fonte: Jossifresben/BibCrit, análises data/cache reconstruídas em
 * 1.551 colações e 3.323 testemunhas; análises/código Apache-2.0,
 * corpora de origem com licenças mistas declaradas no manifesto do
 * módulo (MT/DSS/Peshitta/Samaritano CC BY-NC 4.0, LXX Rahlfs
 * CC BY-NC-SA 4.0, SBLGNT CC BY 4.0 + MorphGNT CC BY-SA 3.0, Targum
 * Sefaria CC BY-SA, Vulgata Clementina domínio público). Leituras das
 * testemunhas ficam no original; glosa traduzida não é texto ARC.
 */

import { getBookName, formatReference, CANON_BOOKS } from '../core/canon.js';
import { loadEbAppJson, clearEbAppCache, ebappMissingMessage } from './ebapp.js';
import { registerExternalSourceSummaryProvider } from './original-sources-badges.js';

const WITNESS_LABELS_PT = Object.freeze({
  MT: 'Texto Massorético (Hebraico)',
  MASORETIC: 'Texto Massorético (Hebraico)',
  LXX: 'Septuaginta (Grego)',
  SEPTUAGINT: 'Septuaginta (Grego)',
  DSS: 'Manuscritos do Mar Morto (Qumrã)',
  QUMRAN: 'Manuscritos do Mar Morto (Qumrã)',
  SP: 'Pentateuco Samaritano',
  SAMARITAN: 'Pentateuco Samaritano',
  PESHITTA: 'Peshitta Siríaca',
  SYRIAC: 'Peshitta Siríaca',
  TARGUM: 'Targum Aramaico',
  VULGATE: 'Vulgata Latina',
  VULGATA: 'Vulgata Latina',
  SBLGNT: 'SBL Greek New Testament',
  NA28: 'Nestle-Aland 28',
  TR: 'Textus Receptus'
});

let dadosCache = null;
let dadosPromise = null;
let indiceCache = null;

function livroIdDe(nome) {
  const key = String(nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const livro = CANON_BOOKS.find((b) => String(b.name || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() === key);
  return livro ? livro.id : 0;
}

async function loadDados() {
  if (dadosCache) return dadosCache;
  if (!dadosPromise) {
    dadosPromise = loadEbAppJson('bibcrit-pt', 'dados')
      .then((dados) => {
        if (!dados || !Array.isArray(dados.colacoes)) {
          throw new Error('O módulo BibCrit_PT_ARC.ebapp está instalado, mas veio sem as colações. Baixe o arquivo de novo na conversa e substitua o da pasta de Aplicações. Depois toque em "Tentar de novo".');
        }
        dadosCache = dados.colacoes.map((c) => ({
          ...c,
          livroId: livroIdDe(c.livro),
          capitulo: Number(c.capitulo) || 0,
          versiculo: Number(c.versiculo) || 0
        }));
        indiceCache = new Map();
        for (const c of dadosCache) {
          if (!c.livroId || !c.capitulo) continue;
          const key = `${c.livroId}:${c.capitulo}`;
          if (!indiceCache.has(key)) indiceCache.set(key, []);
          indiceCache.get(key).push(c);
        }
        return dadosCache;
      })
      .finally(() => { dadosPromise = null; });
  }
  return dadosPromise;
}

export function clearBibCritCache() {
  dadosCache = null;
  dadosPromise = null;
  indiceCache = null;
  clearEbAppCache('bibcrit-pt');
}

export function buildBibCritCollationCacheKey(collationId) {
  const id = String(collationId || '').trim();
  return id ? `bibcrit_col::${id}` : '';
}

function translateWitnessCodePt(rawCode) {
  const up = String(rawCode || '').trim().toUpperCase();
  if (!up) return 'Testemunha';
  return WITNESS_LABELS_PT[up] || up;
}

function enrichCollation(c) {
  const book = c.livroId || 0;
  const chapter = c.capitulo || 1;
  const verse = c.versiculo || 1;
  return {
    id: c.id,
    book,
    chapter,
    verse,
    refPt: book >= 1 && book <= 66 && c.capitulo
      ? formatReference(book, chapter, c.versiculo || undefined)
      : (c.referenciaOriginal || ''),
    category: c.categoriaOriginal || '',
    categoryPt: c.categoriaPt || 'Colação Crítica',
    title: c.tituloPt || c.categoriaPt || 'Colação Crítica',
    summaryOrig: c.resumoOriginal || '',
    summaryPt: c.resumoPt || '',
    summaryDisplay: c.resumoPt || '',
    summarySecondary: '',
    summaryDisplayMode: 'pt',
    isTranslatedPt: true,
    cacheKey: buildBibCritCollationCacheKey(c.id),
    sourceFile: c.fonteArquivo || '',
    confianca: c.confianca,
    hipoteses: Array.isArray(c.hipoteses) ? c.hipoteses : [],
    witnesses: (Array.isArray(c.testemunhas) ? c.testemunhas : []).map((w) => ({
      code: String(w.codigo || '').trim().toUpperCase(),
      labelPt: translateWitnessCodePt(w.codigo),
      readingText: String(w.leitura || '').trim(),
      noteEn: '',
      notaPt: String(w.notaPt || '').trim()
    }))
  };
}

/**
 * Resumo leve por capítulo para a etiqueta de função Variantes e
 * Versões. Sem módulo, sem etiqueta (nunca erro na leitura).
 */
export async function getBibCritChapterSummary(book, chapter) {
  const b = Number(book) || 0;
  const c = Math.max(1, Number(chapter) || 1);
  if (b < 1 || b > 66) return { available: false, byVerse: {} };
  try {
    await loadDados();
  } catch (err) {
    return { available: false, byVerse: {} };
  }
  const rows = (indiceCache && indiceCache.get(`${b}:${c}`)) || [];
  const byVerse = {};
  for (const r of rows) {
    if (r.versiculo > 0) {
      byVerse[r.versiculo] = { collationCount: (byVerse[r.versiculo]?.collationCount || 0) + 1 };
    }
  }
  return {
    available: true,
    projectId: 'bibcrit',
    book: b,
    chapter: c,
    byVerse,
    getResourcesForVerse(verseNum) {
      const slot = byVerse[Number(verseNum) || 0];
      if (!slot || !slot.collationCount) return [];
      return [{
        id: 'bibcrit_collation',
        label: `Colação Crítica (${slot.collationCount})`,
        sub: 'Comparação textual entre testemunhas e análises (BibCrit em português)',
        accentColor: '#c2410c',
        sourceId: 'bibcrit',
        variantCount: slot.collationCount,
        tab: 'interlinear',
        subTab: '',
        focusSection: ''
      }];
    }
  };
}

registerExternalSourceSummaryProvider('bibcrit', (book, chapter) =>
  getBibCritChapterSummary(book, chapter)
);

/**
 * Colações do módulo para o versículo (ou capítulo, quando o versículo
 * não tem registro exato). Sem módulo: available=false com a mensagem
 * honesta de download, nunca inglês nem tradução em tempo de execução.
 */
export async function getBibCritVerseBundle(book, chapter, verse) {
  const b = Number(book) || 1;
  const c = Math.max(1, Number(chapter) || 1);
  const v = Math.max(1, Number(verse) || 1);
  let todas;
  try {
    todas = await loadDados();
  } catch (err) {
    return {
      available: false,
      hasVerse: false,
      matchScope: 'none',
      projectId: 'bibcrit',
      book: b,
      chapter: c,
      verse: v,
      refPt: formatReference(b, c, v),
      bookNamePt: b >= 1 && b <= 66 ? getBookName(b) : `Livro ${b}`,
      missingMessage: (err && err.message) || ebappMissingMessage('bibcrit-pt'),
      collations: []
    };
  }
  const doCapitulo = (indiceCache && indiceCache.get(`${b}:${c}`)) || [];
  let rows = doCapitulo.filter((x) => x.versiculo === v);
  let matchScope = 'verse';
  if (!rows.length) {
    rows = doCapitulo.slice(0, 12);
    matchScope = rows.length ? 'chapter' : 'none';
  }
  const collations = rows.map(enrichCollation);
  return {
    available: true,
    hasVerse: matchScope === 'verse' && collations.length > 0,
    matchScope,
    projectId: 'bibcrit',
    displayName: 'BibCrit — Colação Crítica (português — padrão ARC)',
    author: 'Jose Fresco Benaim / BibCrit',
    license: 'Apache-2.0 (análises); corpora com licenças mistas no manifesto do módulo',
    repoUrl: 'https://github.com/Jossifresben/BibCrit',
    edition: 'BibCrit em português (módulo BibCrit_PT_ARC.ebapp)',
    book: b,
    bookNamePt: b >= 1 && b <= 66 ? getBookName(b) : `Livro ${b}`,
    chapter: c,
    verse: v,
    refPt: formatReference(b, c, v),
    totalColacoes: todas.length,
    collations
  };
}

export async function buildBibCritAiGroundingText(book, chapter, verse) {
  const bundle = await getBibCritVerseBundle(book, chapter, verse);
  if (!bundle || !bundle.available || bundle.matchScope === 'none' || !bundle.collations.length) {
    return '';
  }
  const lines = [
    `[DADOS ACADÊMICOS VERIFICADOS — BIBCRIT EM PORTUGUÊS (${bundle.edition}) | ${bundle.refPt}]`,
    `Fonte / Autoria: ${bundle.author} (${bundle.license})`
  ];
  for (const item of bundle.collations.slice(0, 8)) {
    const witStr = item.witnesses.length
      ? ` | Testemunhas: ${item.witnesses.map((w) => `${w.code}="${w.readingText}"`).join('; ')}`
      : '';
    lines.push(`- [${item.categoryPt}] ${item.title} (${item.refPt}): ${item.summaryDisplay}${witStr}`);
  }
  return lines.join('\n');
}

// FIM bibcrit-service.js

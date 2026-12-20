/**
 * Motor de Variantes e Impacto (Item 6 do plano das 24 ferramentas,
 * 19/12/2026).
 *
 * Reúne as variantes do capítulo das fontes instaladas — colações do
 * BibCrit_PT_ARC, diferenças de edição SBLGNT × Nestle 1904 da base
 * do Texto Original — e ranqueia por 4 marcadores objetivos com a
 * fórmula declarada na tela: Gramática, Sentido, Tradução e Peso
 * doutrinário aparente. A pontuação é régua de organização para
 * estudo, nunca medida de importância teológica (aviso obrigatório
 * na tela). Leituras/testemunhas = Fato; pontuação = Modelo.
 * CNTR e HOTTP entram no detalhe do versículo, sob demanda.
 */
import { formatReference } from '../core/canon.js';
import {
  getBibCritChapterSummary, getBibCritVerseBundle
} from './bibcrit-service.js';
import { getEditionDiffsInScope } from './macula-service.js';
import { cntrDoVersiculo, ubsHottpDoVersiculo } from './fontes-novas-service.js';

const THEOLOGICAL_TERMS = [
  'deus', 'cristo', 'jesus', 'espírito', 'espirito', 'trindade',
  'sangue', 'senhor', 'filho', 'pai', 'graça', 'graca', 'fé', 'fe',
  'salvação', 'salvacao', 'pecado', 'ressurreição', 'ressurreicao',
  'θεο', 'χριστ', 'ιησου', 'πνευμα', 'κυριο', 'υιο', 'πατηρ',
  'אלהים', 'יהוה', 'משיח'
];
const GRAMMAR_TERMS = [
  'indicativo', 'subjuntivo', 'imperativo', 'tempo', 'modo', 'caso',
  'pessoa', 'número', 'numero', 'gênero', 'genero', 'voz', 'particípio',
  'participio', 'infinitivo', 'artigo', 'pronome', 'preposição',
  'preposicao', 'gramátic', 'gramatic', 'morfolog', 'sintax'
];

function withTimeout(promise, fallback, ms = 12000) {
  return Promise.race([
    promise,
    new Promise((resolve) => { setTimeout(() => resolve(fallback), ms); })
  ]);
}

function normalizeText(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[̀-֑ͯ-ֽֿ-ׇ]/g, '')
    .toLowerCase();
}

function editDistanceRatio(a, b) {
  const x = normalizeText(a).replace(/\s+/g, ' ').trim();
  const y = normalizeText(b).replace(/\s+/g, ' ').trim();
  if (!x || !y) return 1;
  const maxLen = Math.max(x.length, y.length);
  let same = 0;
  const minLen = Math.min(x.length, y.length);
  for (let i = 0; i < minLen; i += 1) {
    if (x[i] === y[i]) same += 1;
  }
  return 1 - same / maxLen;
}

/**
 * Marcadores 0-1 de um item, com a razão de cada um.
 * Fórmula do escore (declarada na tela):
 * Gramática×30 + Sentido×30 + Tradução×25 + Peso aparente×15.
 */
export function scoreVariant(item) {
  const haystack = normalizeText(
    `${item.title} ${item.categoryPt || ''} ${item.summary || ''}`
  );
  const readings = (item.readings || []).map((r) => r.text).filter(Boolean);
  const lengths = readings.map((r) => r.length);
  const maxLen = lengths.length ? Math.max(...lengths) : 0;
  const minLen = lengths.length ? Math.min(...lengths) : 0;
  const hasOmission = readings.length >= 2 && minLen <= 2 && maxLen >= 12;
  const smallDiff = readings.length >= 2
    && editDistanceRatio(readings[0], readings[1]) <= 0.25
    && Math.abs(maxLen - minLen) <= 3;

  const grammarHit = GRAMMAR_TERMS.some((term) => haystack.includes(term));
  const gramatica = grammarHit ? 1 : smallDiff ? 0.8 : 0.2;
  const sentido = hasOmission ? 1
    : maxLen - minLen >= 20 ? 0.9
      : maxLen - minLen >= 8 ? 0.6
        : smallDiff ? 0.5 : 0.3;
  const traducao = hasOmission || maxLen - minLen >= 8 ? 1
    : smallDiff ? 0.7 : 0.4;
  const theoHits = THEOLOGICAL_TERMS
    .filter((term) => haystack.includes(normalizeText(term))).length;
  const doutrinario = Math.min(1, theoHits / 2);

  const score = Math.round(
    gramatica * 30 + sentido * 30 + traducao * 25 + doutrinario * 15
  );
  return {
    score,
    markers: {
      gramatica: {
        value: gramatica,
        reason: grammarHit
          ? 'a análise da fonte fala de gramática/morfologia'
          : smallDiff
            ? 'leituras diferem por poucas letras (forma verbal/caso provável)'
            : 'sem marcador gramatical claro nas fontes'
      },
      sentido: {
        value: sentido,
        reason: hasOmission
          ? 'adição/omissão de trecho entre as leituras'
          : maxLen - minLen >= 8
            ? 'leituras com extensão bem diferente'
            : 'diferença curta de redação'
      },
      traducao: {
        value: traducao,
        reason: traducao >= 1
          ? 'muda o texto que a versão de comparação traduz'
          : 'pode mudar a forma traduzida (ex.: afirmação × exortação)'
      },
      doutrinario: {
        value: doutrinario,
        reason: theoHits
          ? `${theoHits} ${Number(theoHits)===1?'termo':'termos'}-chave teológico(s) na análise`
          : 'sem termo-chave teológico na análise'
      }
    }
  };
}

/**
 * Variantes do capítulo ranqueadas. Cada fonte degrada sozinha.
 */
export async function getChapterVariants({ book = 45, chapter = 5 } = {}) {
  const b = Number(book) || 45;
  const c = Math.max(1, Number(chapter) || 1);
  const [summary, diffs] = await Promise.all([
    withTimeout(getBibCritChapterSummary(b, c).catch(() => null), null),
    withTimeout(
      getEditionDiffsInScope({ book: b, chapter: c, limit: 200 })
        .catch(() => []),
      []
    )
  ]);

  const items = [];
  const versesWithCollation = new Set();
  let bibcritMissing = '';
  if (summary && summary.available) {
    const verses = Object.keys(summary.byVerse || {})
      .map(Number).sort((x, y) => x - y);
    for (const verse of verses.slice(0, 40)) {
      const bundle = await withTimeout(
        getBibCritVerseBundle(b, c, verse).catch(() => null), null
      );
      if (!bundle || !bundle.hasVerse) continue;
      versesWithCollation.add(verse);
      bundle.collations.forEach((col, i) => {
        const item = {
          id: `bibcrit-${verse}-${i}`,
          source: 'BibCrit',
          book: b, chapter: c, verse,
          refPt: formatReference(b, c, verse),
          title: col.title,
          categoryPt: col.categoryPt || '',
          summary: col.summaryDisplay || '',
          readings: (col.witnesses || []).map((w) => ({
            witness: w.labelPt || w.code,
            text: w.readingText || '',
            note: w.notaPt || ''
          })),
          witnesses: (col.witnesses || [])
            .map((w) => w.labelPt || w.code).filter(Boolean)
        };
        items.push({ ...item, ...scoreVariant(item) });
      });
    }
  } else {
    const probe = await withTimeout(
      getBibCritVerseBundle(b, c, 1).catch(() => null), null
    );
    bibcritMissing = probe && probe.missingMessage
      ? probe.missingMessage
      : 'Módulo BibCrit_PT_ARC.ebapp não encontrado no aparelho.';
  }

  (Array.isArray(diffs) ? diffs : []).forEach((diff) => {
    if (versesWithCollation.has(diff.verse)) return;
    const item = {
      id: `edicao-${diff.verse}`,
      source: 'SBLGNT × Nestle 1904',
      book: b, chapter: c, verse: diff.verse,
      refPt: diff.refPt,
      title: `Diferença de edição: ${diff.diffKind}`,
      categoryPt: diff.diffKind,
      summary: 'O texto grego das duas edições da base difere neste versículo.',
      readings: [
        { witness: 'SBLGNT', text: diff.sblgntText, note: '' },
        { witness: 'Nestle 1904', text: diff.n1904Text, note: '' }
      ],
      witnesses: ['SBLGNT', 'Nestle 1904']
    };
    items.push({ ...item, ...scoreVariant(item) });
  });

  items.sort((x, y) => y.score - x.score || x.verse - y.verse);
  return {
    book: b, chapter: c,
    refPt: formatReference(b, c),
    items,
    bibcritMissing,
    hasEditionDiffs: Array.isArray(diffs) && diffs.length > 0
  };
}

/** Detalhe sob demanda: manuscritos CNTR + nota HOTTP do versículo. */
export async function getVariantDetail({ book, chapter, verse }) {
  const [cntrRows, hottpRows] = await Promise.all([
    withTimeout(cntrDoVersiculo(book, chapter, verse)
      .catch((err) => ({ __error: String((err && err.message) || err || '') })),
    { __error: 'tempo esgotado' }),
    withTimeout(ubsHottpDoVersiculo(book, chapter, verse)
      .catch((err) => ({ __error: String((err && err.message) || err || '') })),
    { __error: 'tempo esgotado' })
  ]);
  const cntrError = cntrRows && cntrRows.__error ? cntrRows.__error : '';
  const readings = new Map();
  if (!cntrError && Array.isArray(cntrRows)) {
    for (const row of cntrRows) {
      const text = String(row.limpo || '').trim();
      if (!text) continue;
      if (!readings.has(text)) readings.set(text, []);
      const label = String(row.sigla || row.nome_pt || '').trim();
      if (label) readings.get(text).push(label);
    }
  }
  return {
    cntrError,
    cntrReadings: [...readings.entries()]
      .map(([text, witnesses]) => ({ text, witnesses })),
    hottpError: hottpRows && hottpRows.__error ? hottpRows.__error : '',
    hottp: Array.isArray(hottpRows) ? hottpRows.map((row) => ({
      referencia: row.referencia_pt || '',
      observacao: row.observacao_pt || '',
      sugestao: row.sugestao_pt || ''
    })) : []
  };
}

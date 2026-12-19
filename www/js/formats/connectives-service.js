/**
 * Motor do Laboratório de Conectivos (Item 18 do plano das 24
 * ferramentas, 19/12/2026).
 *
 * Lê o trecho na base do Texto Original (somente leitura, via
 * macula-service), detecta conectivos gregos e hebraicos, classifica
 * a função provável de cada um e monta a cadeia de proposições.
 * Selos: presença/posição do conectivo = Fato; função provável e
 * detecção de omissão na tradução = Modelo; intenção argumentativa
 * = Inferência. Sem a base no aparelho, devolve available:false
 * para a tela degradar em pt-BR — nunca inventa análise.
 */
import { formatReference, getChapterMaxVerse } from '../core/canon.js';
import { getMaculaVerseBundle } from './macula-service.js';
import { loadPericopesPt } from './pericopes-pt-service.js';

export const CONNECTIVE_FUNCTIONS = Object.freeze({
  fundamento: 'Fundamento / razão',
  conclusao: 'Conclusão',
  contraste: 'Contraste',
  finalidade: 'Finalidade',
  condicao: 'Condição',
  explicacao: 'Explicação',
  evidencia: 'Evidência / confirmação',
  resultado: 'Resultado',
  conteudo: 'Conteúdo (o que foi dito/crido)',
  ligacao: 'Ligação / continuação',
  alternativa: 'Alternativa'
});

// lema normalizado (sem acento/pontos) -> função provável + alternativas
const GREEK_CONNECTIVES = Object.freeze({
  'γαρ': { fn: 'fundamento', alt: ['fundamento', 'explicacao', 'evidencia'] },
  'ουν': { fn: 'conclusao', alt: ['conclusao', 'ligacao'] },
  'δε': { fn: 'contraste', alt: ['contraste', 'ligacao', 'explicacao'] },
  'αλλα': { fn: 'contraste', alt: ['contraste', 'explicacao'] },
  'ινα': { fn: 'finalidade', alt: ['finalidade', 'resultado', 'conteudo'] },
  'οπως': { fn: 'finalidade', alt: ['finalidade', 'resultado'] },
  'οτι': { fn: 'explicacao', alt: ['explicacao', 'conteudo', 'fundamento'] },
  'επει': { fn: 'fundamento', alt: ['fundamento', 'explicacao'] },
  'επειδη': { fn: 'fundamento', alt: ['fundamento', 'explicacao'] },
  'διοτι': { fn: 'fundamento', alt: ['fundamento', 'explicacao'] },
  'ει': { fn: 'condicao', alt: ['condicao', 'explicacao'] },
  'εαν': { fn: 'condicao', alt: ['condicao', 'ligacao'] },
  'ωστε': { fn: 'resultado', alt: ['resultado', 'conclusao', 'finalidade'] },
  'αρα': { fn: 'conclusao', alt: ['conclusao', 'fundamento'] },
  'τοινυν': { fn: 'conclusao', alt: ['conclusao', 'ligacao'] },
  'διο': { fn: 'conclusao', alt: ['conclusao', 'ligacao'] },
  'μεν': { fn: 'ligacao', alt: ['ligacao', 'contraste'] },
  'και': { fn: 'ligacao', alt: ['ligacao', 'contraste', 'resultado'], discourseOnly: true },
  'η': { fn: 'alternativa', alt: ['alternativa', 'explicacao'] },
  'μηποτε': { fn: 'finalidade', alt: ['finalidade', 'condicao'] }
});

const HEBREW_CONNECTIVES = Object.freeze({
  'כי': { fn: 'fundamento', alt: ['fundamento', 'explicacao', 'conteudo'] },
  'לכן': { fn: 'conclusao', alt: ['conclusao', 'fundamento'] },
  'פן': { fn: 'finalidade', alt: ['finalidade', 'condicao'] },
  'למען': { fn: 'finalidade', alt: ['finalidade', 'resultado'] },
  'אשר': { fn: 'explicacao', alt: ['explicacao', 'conteudo', 'ligacao'] },
  'אם': { fn: 'condicao', alt: ['condicao', 'explicacao'] },
  'ו': { fn: 'ligacao', alt: ['ligacao', 'contraste', 'resultado'], discourseOnly: true }
});

// Marcadores em português que costumam traduzir cada conectivo.
// Heurística declarada como Modelo: ausência do marcador sugere
// omissão/fusão, não prova — a versão pode ter fundido na sintaxe.
const PT_MARKERS = Object.freeze({
  'γαρ': ['porque', 'pois', 'porquanto'],
  'ουν': ['portanto', 'pois', 'logo', 'assim', 'então', 'entao'],
  'δε': ['mas', 'porém', 'porem', 'contudo', 'e', 'ora'],
  'αλλα': ['mas', 'porém', 'porem', 'contudo', 'antes'],
  'ινα': ['para que', 'a fim de', 'que'],
  'οπως': ['para que', 'a fim de', 'de modo que'],
  'οτι': ['porque', 'que', 'pois'],
  'επει': ['visto que', 'porque', 'pois', 'já que', 'ja que'],
  'επειδη': ['visto que', 'porque', 'pois'],
  'διοτι': ['porque', 'pois'],
  'ει': ['se'],
  'εαν': ['se'],
  'ωστε': ['de modo que', 'assim que', 'de sorte que', 'portanto'],
  'αρα': ['portanto', 'logo', 'assim'],
  'τοινυν': ['portanto', 'pois'],
  'διο': ['por isso', 'portanto', 'pelo que'],
  'μεν': ['por um lado', 'na verdade', 'certamente'],
  'και': ['e', 'também', 'tambem'],
  'η': ['ou'],
  'כי': ['porque', 'pois', 'que'],
  'לכן': ['portanto', 'por isso', 'assim'],
  'פן': ['para que não', 'para que nao', 'não aconteça', 'nao aconteca'],
  'למען': ['para que', 'a fim de', 'por amor de'],
  'אשר': ['que', 'o qual', 'a qual'],
  'אם': ['se'],
  'ו': ['e', 'mas', 'então', 'entao']
});

function normalizeLemma(lemma) {
  return String(lemma || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f\u0591-\u05BD\u05BF-\u05C7]/g, '')
    .replace(/ς/g, 'σ')
    .trim()
    .toLowerCase();
}

function connectiveMeta(token) {
  const key = normalizeLemma(token.lemma);
  const meta = GREEK_CONNECTIVES[key] || HEBREW_CONNECTIVES[key] || null;
  if (!meta) return null;
  if (meta.discourseOnly) {
    // καί / וְ só entram como conectivo discursivo no começo do
    // versículo/cláusula; no meio costumam só ligar palavras.
    const pos = Number(token.posIdx) || 0;
    if (pos > 2) return null;
  }
  return { key, ...meta };
}

function isDiaTouto(tokens, index) {
  const tok = tokens[index];
  const next = tokens[index + 1];
  if (!tok || !next) return false;
  return normalizeLemma(tok.lemma) === 'δια'
    && ['ουτοσ', 'τουτο'].includes(normalizeLemma(next.lemma));
}

/**
 * Intervalo da perícope que contém o versículo (módulo PericopesPT),
 * para o trecho padrão da tela. Null quando o módulo não está no
 * aparelho ou nenhuma perícope cobre o versículo.
 */
export async function getPericopeRange(book, chapter, verse) {
  try {
    const data = await loadPericopesPt();
    const bookData = data && data.livros && data.livros[String(book)];
    if (!bookData) return null;
    let best = null;
    for (const rows of Object.values(bookData)) {
      for (const row of Array.isArray(rows) ? rows : []) {
        const [capIni, verIni, capFim, verFim, titulo] = row;
        const startsBefore = capIni < chapter
          || (capIni === chapter && verIni <= verse);
        const endsAfter = capFim > chapter
          || (capFim === chapter && verFim >= verse);
        if (!startsBefore || !endsAfter) continue;
        const span = (capFim - capIni) * 200 + (verFim - verIni);
        if (!best || span < best.span) {
          best = {
            span, title: String(titulo || ''),
            chapterStart: Number(capIni), verseStart: Number(verIni),
            chapterEnd: Number(capFim), verseEnd: Number(verFim)
          };
        }
      }
    }
    return best;
  } catch (err) {
    return null;
  }
}

function verseList(book, chapterStart, verseStart, chapterEnd, verseEnd) {
  const out = [];
  let chapter = Math.max(1, Number(chapterStart) || 1);
  const lastChapter = Math.max(chapter, Number(chapterEnd) || chapter);
  while (chapter <= lastChapter && out.length < 40) {
    const maxVerse = getChapterMaxVerse(book, chapter) || 60;
    const from = chapter === chapterStart ? Math.max(1, Number(verseStart) || 1) : 1;
    const to = chapter === lastChapter
      ? Math.min(maxVerse, Math.max(from, Number(verseEnd) || from))
      : maxVerse;
    for (let verse = from; verse <= to && out.length < 40; verse += 1) {
      out.push({ book, chapter, verse });
    }
    chapter += 1;
  }
  return out;
}

/**
 * Analisa os conectivos do trecho.
 * Devolve { available, rangeLabel, verses: [{book,chapter,verse,
 * refPt, originalText, tokens}], connectives: [...], propositions:
 * [{index, connectiveId, functionId, text, refPt}] }.
 */
export async function analyzeConnectives({
  book = 45, chapterStart = 1, verseStart = 16,
  chapterEnd = 0, verseEnd = 18
} = {}) {
  const b = Number(book) || 45;
  const cs = Math.max(1, Number(chapterStart) || 1);
  const ce = Math.max(cs, Number(chapterEnd) || cs);
  const refs = verseList(b, cs, verseStart, ce, verseEnd);
  const rangeLabel = refs.length
    ? (refs.length === 1
      ? formatReference(b, refs[0].chapter, refs[0].verse)
      : `${formatReference(b, refs[0].chapter, refs[0].verse)}–${refs[refs.length - 1].chapter === refs[0].chapter ? refs[refs.length - 1].verse : `${refs[refs.length - 1].chapter}:${refs[refs.length - 1].verse}`}`)
    : formatReference(b, cs, verseStart);

  const bundles = [];
  for (const ref of refs) {
    // Sequencial de propósito: o cache de versículos do serviço
    // reaproveita e o trecho é curto (perícope).
    bundles.push(await getMaculaVerseBundle(ref.book, ref.chapter, ref.verse)
      .catch(() => null));
  }
  const available = bundles.some((bundle) => bundle && bundle.available);
  if (!available) {
    return {
      available: false, rangeLabel, verses: [], connectives: [],
      propositions: []
    };
  }

  const verses = refs.map((ref, i) => {
    const bundle = bundles[i];
    const tokens = bundle && bundle.available ? bundle.tokens : [];
    return {
      ...ref,
      refPt: formatReference(ref.book, ref.chapter, ref.verse),
      originalText: tokens.filter((t) => !t.isImplicit)
        .map((t) => t.surface).join(' '),
      isRtl: b <= 39,
      tokens
    };
  });

  // Fluxo único de tokens do trecho, com a referência de cada um.
  const stream = [];
  verses.forEach((verse) => {
    verse.tokens.forEach((token) => stream.push({ token, verse }));
  });

  const connectives = [];
  const propositions = [];
  let current = { connective: null, parts: [], verse: verses[0] || null };
  let pendingPrefix = [];

  const flushProposition = () => {
    // Abertura curta antes do primeiro conectivo (ex.: «οὐ» em
    // Rm 1:16) não vira cartão-fragmento: entra na proposição
    // que o conectivo abre.
    if (!current.connective && current.parts.length <= 3
      && propositions.length === 0) {
      pendingPrefix = current.parts;
      return;
    }
    const text = current.parts.join(' ').trim();
    if (!text && !current.connective) return;
    propositions.push({
      index: propositions.length,
      connectiveId: current.connective ? current.connective.id : '',
      functionId: current.connective ? current.connective.functionId : '',
      text,
      refPt: current.verse ? current.verse.refPt : rangeLabel,
      book: current.verse ? current.verse.book : b,
      chapter: current.verse ? current.verse.chapter : cs,
      verse: current.verse ? current.verse.verse : verseStart
    });
  };

  for (let i = 0; i < stream.length; i += 1) {
    const { token, verse } = stream[i];
    const diaTouto = isDiaTouto(stream.map((s) => s.token), i);
    const meta = diaTouto
      ? { key: 'δια τουτο', fn: 'conclusao', alt: ['conclusao', 'fundamento'] }
      : connectiveMeta(token);
    if (meta) {
      flushProposition();
      const connective = {
        id: `conn-${connectives.length}`,
        book: verse.book, chapter: verse.chapter, verse: verse.verse,
        refPt: verse.refPt,
        posIdx: Number(token.posIdx) || 0,
        surface: diaTouto
          ? `${token.surface} ${stream[i + 1].token.surface}`
          : token.surface,
        lemma: diaTouto ? 'διὰ τοῦτο' : token.lemma,
        lemmaKey: meta.key,
        translit: token.translit || '',
        strong: token.strong || '',
        gloss: token.glossCombined || token.glossDisplay || '',
        functionId: meta.fn,
        functionLabel: CONNECTIVE_FUNCTIONS[meta.fn] || meta.fn,
        alternatives: meta.alt
      };
      connectives.push(connective);
      current = {
        connective,
        parts: [...pendingPrefix, connective.surface],
        verse
      };
      pendingPrefix = [];
      if (diaTouto) i += 1; // τοῦτο já entrou na superfície
      continue;
    }
    if (!token.isImplicit && token.surface) current.parts.push(token.surface);
  }
  flushProposition();
  if (pendingPrefix.length && !propositions.length) {
    propositions.push({
      index: 0, connectiveId: '', functionId: '',
      text: pendingPrefix.join(' '),
      refPt: verses[0] ? verses[0].refPt : rangeLabel,
      book: b, chapter: cs, verse: verseStart
    });
  }

  return { available: true, rangeLabel, verses, connectives, propositions };
}

/**
 * A versão escolhida traduziu o conectivo? Heurística por marcadores
 * em português (Modelo): 'traduzido' quando um marcador aparece no
 * versículo; 'possivelmente-omitido' quando nenhum aparece (pode ter
 * sido fundido na sintaxe — declarar, não condenar a versão).
 */
export function classifyTranslationPresence(connective, verseTextPt) {
  const text = ` ${String(verseTextPt || '').toLowerCase()} `;
  if (!text.trim()) return { status: 'sem-texto', marker: '' };
  const markers = PT_MARKERS[connective.lemmaKey] || [];
  for (const marker of markers) {
    const pattern = new RegExp(`(^|[^a-zà-ÿ])${marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-zà-ÿ]|$)`, 'i');
    if (pattern.test(text)) return { status: 'traduzido', marker };
  }
  return { status: 'possivelmente-omitido', marker: '' };
}

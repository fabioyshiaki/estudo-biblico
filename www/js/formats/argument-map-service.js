/**
 * Motor do Mapa de Argumento do Livro (Item 22 do plano das 24
 * ferramentas, 19/12/2026).
 *
 * Esboço estrutural do livro em blocos (Tese, Fundamento, Objeção,
 * Resposta, Conclusão, Aplicação) combinando fontes reais, somente
 * leitura: perícopes do módulo PericopesPT (divisão), conectivos de
 * transição do Laboratório de Conectivos (Item 18), perguntas
 * retóricas detectadas nos tokens do Texto Original, citações do AT
 * pelas referências cruzadas e notas/perguntas unfoldingWord quando
 * o módulo está instalado. O papel de cada bloco é classificação
 * automática declarada como Modelo, com a evidência ao lado —
 * conectivos/perguntas/citações são Fato, a divisão é Modelo e a
 * estratégia argumentativa é Inferência.
 *
 * Edição do Fabio prevalece: título, papel e nota por bloco ficam em
 * localStorage (gobible_arg_map_user_v1) e vencem o cálculo
 * automático, com restauração da divisão automática.
 */
import { formatReference, getBookName } from '../core/canon.js';
import { loadPericopesPt } from './pericopes-pt-service.js';
import { analyzeConnectives } from './connectives-service.js';
import { getMaculaVerseBundle } from './macula-service.js';
import { getXrefsForVerse } from './xref-service.js';
import { uwNotasDoVersiculo } from './fontes-novas-service.js';
import { saveExegesisNote } from './verse-user-data.js';

export const ARGUMENT_ROLES = Object.freeze({
  tese: { label: 'Tese', color: '#b91c1c' },
  fundamento: { label: 'Fundamento', color: '#047857' },
  objecao: { label: 'Objeção', color: '#b45309' },
  resposta: { label: 'Resposta', color: '#0e7490' },
  conclusao: { label: 'Conclusão', color: '#6d28d9' },
  aplicacao: { label: 'Aplicação', color: '#a21caf' }
});

const USER_KEY = 'gobible_arg_map_user_v1';
const QUESTION_LEMMAS = new Set([
  'τις', 'τι', 'πως', 'που', 'ποτε', 'διατι', 'μη', 'ου', 'αρα',
  'מי', 'מה', 'איך', 'למה', 'מדוע', 'ה'
]);

function normalizeLemma(lemma) {
  return String(lemma || '')
    .normalize('NFD')
    .replace(/[̀-֑ͯ-ֽֿ-ׇ]/g, '')
    .replace(/ς/g, 'σ')
    .trim()
    .toLowerCase();
}

function withTimeout(promise, fallback, ms = 12000) {
  return Promise.race([
    promise,
    new Promise((resolve) => { setTimeout(() => resolve(fallback), ms); })
  ]);
}

export function readArgumentMapEdits(book) {
  try {
    const raw = window.localStorage.getItem(USER_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const byBook = parsed && typeof parsed === 'object'
      ? parsed[String(book)] : null;
    return byBook && typeof byBook === 'object' ? byBook : {};
  } catch (err) {
    return {};
  }
}

export function saveArgumentMapEdit(book, blockId, edit) {
  try {
    const raw = window.localStorage.getItem(USER_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const all = parsed && typeof parsed === 'object' ? parsed : {};
    const byBook = all[String(book)] && typeof all[String(book)] === 'object'
      ? all[String(book)] : {};
    byBook[blockId] = { ...(byBook[blockId] || {}), ...edit };
    all[String(book)] = byBook;
    window.localStorage.setItem(USER_KEY, JSON.stringify(all));
    return byBook[blockId];
  } catch (err) {
    return edit;
  }
}

export function clearArgumentMapEdits(book) {
  try {
    const raw = window.localStorage.getItem(USER_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === 'object') {
      delete parsed[String(book)];
      window.localStorage.setItem(USER_KEY, JSON.stringify(parsed));
    }
  } catch (err) { /* armazenamento indisponível */ }
}

function blockId(book, chapterStart, verseStart, chapterEnd, verseEnd) {
  return `${book}:${chapterStart}:${verseStart}-${chapterEnd}:${verseEnd}`;
}

function rangeLabel(book, block) {
  const start = formatReference(book, block.chapterStart, block.verseStart);
  if (block.chapterStart === block.chapterEnd
    && block.verseStart === block.verseEnd) return start;
  return `${start}–${block.chapterEnd === block.chapterStart
    ? block.verseEnd : `${block.chapterEnd}:${block.verseEnd}`}`;
}

async function blockEvidence(book, block) {
  const sampleEndVerse = block.chapterStart === block.chapterEnd
    ? Math.min(block.verseEnd, block.verseStart + 2)
    : block.verseStart + 2;
  const [connectives, firstBundle, xrefs, uw] = await Promise.all([
    withTimeout(analyzeConnectives({
      book,
      chapterStart: block.chapterStart,
      verseStart: block.verseStart,
      chapterEnd: block.chapterStart,
      verseEnd: sampleEndVerse
    }).catch(() => null), null),
    withTimeout(getMaculaVerseBundle(
      book, block.chapterStart, block.verseStart
    ).catch(() => null), null),
    withTimeout(getXrefsForVerse(
      book, block.chapterStart, block.verseStart
    ).catch(() => []), []),
    withTimeout(uwNotasDoVersiculo(
      book, block.chapterStart, block.verseStart, 5, 0
    ).catch(() => null), null)
  ]);

  const tokens = firstBundle && firstBundle.available
    ? firstBundle.tokens : [];
  const questions = [];
  if (connectives && connectives.verses) {
    for (const verse of connectives.verses) {
      const hasQuestion = verse.tokens.some((token) => {
        const key = normalizeLemma(token.lemma);
        return QUESTION_LEMMAS.has(key)
          && ['τις', 'τι', 'πως', 'מי', 'מה', 'למה', 'מדוע'].includes(key);
      });
      const surface = verse.tokens.map((t) => t.surface).join(' ');
      if (hasQuestion || surface.includes(';') || surface.includes('?')) {
        questions.push({
          book, chapter: verse.chapter, verse: verse.verse,
          refPt: verse.refPt, originalText: verse.originalText
        });
      }
    }
  }
  const imperatives = tokens.filter((t) => /imperat/i.test(
    `${t.mood || ''} ${t.moodPt || ''}`
  )).length;
  const atCitations = (Array.isArray(xrefs) ? xrefs : [])
    .filter((x) => {
      const targetBook = Number(x.book || x.targetBook || x.toBook) || 0;
      return book >= 40 && targetBook >= 1 && targetBook <= 39;
    })
    .slice(0, 6)
    .map((x) => ({
      book: Number(x.book || x.targetBook || x.toBook),
      chapter: Number(x.chapter || x.targetChapter || x.toChapter) || 1,
      verse: Number(x.verse || x.targetVerse || x.toVerse) || 1
    }));
  return {
    connectives: connectives && connectives.available
      ? connectives.connectives.map((c) => ({
        lemma: c.lemma, surface: c.surface,
        functionId: c.functionId, functionLabel: c.functionLabel,
        refPt: c.refPt
      }))
      : [],
    questions,
    imperatives,
    atCitations,
    uwNotes: uw && Array.isArray(uw.items)
      ? uw.items.slice(0, 3).map((item) => ({
        titulo: item.titulo || '', recurso: item.recurso || ''
      }))
      : []
  };
}

function classifyRole(block, evidence, index, previousRole) {
  const firstConnective = evidence.connectives[0];
  const functions = evidence.connectives.map((c) => c.functionId);
  if (evidence.questions.length
    && evidence.questions[0].verse <= block.verseStart + 1) {
    return {
      role: 'objecao',
      reason: `pergunta retórica logo na abertura (${evidence.questions[0].refPt})`
    };
  }
  if (previousRole === 'objecao') {
    return { role: 'resposta', reason: 'bloco seguinte a uma objeção' };
  }
  if (firstConnective
    && ['conclusao', 'resultado'].includes(firstConnective.functionId)) {
    return {
      role: 'conclusao',
      reason: `abre com ${firstConnective.lemma} (${firstConnective.functionLabel})`
    };
  }
  if (evidence.imperatives >= 2) {
    return {
      role: 'aplicacao',
      reason: `${evidence.imperatives} ${Number(evidence.imperatives)===1?'imperativo':'imperativos'} no versículo de abertura`
    };
  }
  if (index <= 1 && functions.includes('fundamento')) {
    return {
      role: 'tese',
      reason: 'bloco inicial sustentado por conectivo de fundamento'
    };
  }
  if (functions.includes('fundamento')) {
    return { role: 'fundamento', reason: 'conectivo de fundamento no bloco' };
  }
  return {
    role: 'fundamento',
    reason: 'desenvolvimento do argumento (sem marcador mais específico)'
  };
}

function mergeToBookLevel(blocks) {
  const merged = [];
  for (const block of blocks) {
    const last = merged[merged.length - 1];
    if (last && block.chapterStart - last.chapterStart < 2
      && merged.length && (last.chapterEnd - last.chapterStart) < 1) {
      last.chapterEnd = block.chapterEnd;
      last.verseEnd = block.verseEnd;
      last.titles.push(block.title);
    } else {
      merged.push({ ...block, titles: [block.title] });
    }
  }
  return merged.map((block) => ({
    ...block,
    title: block.titles.filter(Boolean).join(' · ') || block.title
  }));
}

function splitToParagraphs(blocks) {
  const out = [];
  for (const block of blocks) {
    if (block.chapterStart !== block.chapterEnd
      || block.verseEnd - block.verseStart < 8) {
      out.push(block);
      continue;
    }
    let start = block.verseStart;
    let part = 1;
    while (start <= block.verseEnd) {
      const end = Math.min(block.verseEnd, start + 4);
      out.push({
        ...block,
        verseStart: start,
        verseEnd: end,
        title: part === 1 ? block.title : `${block.title} (continuação)`
      });
      start = end + 1;
      part += 1;
    }
  }
  return out;
}

/**
 * Mapa do livro no nível pedido: 'livro' | 'secoes' | 'paragrafos'.
 * Sem o módulo de períopes, available:false com aviso honesto.
 */
export async function buildArgumentMap({
  book = 45, level = 'secoes', sourceId = 'bsb'
} = {}) {
  const b = Number(book) || 45;
  let data = null;
  try {
    data = await withTimeout(loadPericopesPt(), null);
  } catch (err) {
    data = null;
  }
  const bookData = data && data.livros && data.livros[String(b)];
  if (!bookData) {
    return {
      available: false, book: b, bookName: getBookName(b), level,
      blocks: [],
      missingMessage: 'Módulo PericopesPT.ebapp não encontrado no aparelho: sem a divisão em perícopes não há blocos para mapear. Baixe o arquivo na conversa, mova para EstudoBiblico/Download e abra o aplicativo.'
    };
  }
  const rows = bookData[sourceId] || bookData.bsb
    || Object.values(bookData)[0] || [];
  let blocks = rows.map((row) => ({
    chapterStart: Number(row[0]) || 1,
    verseStart: Number(row[1]) || 1,
    chapterEnd: Number(row[2]) || Number(row[0]) || 1,
    verseEnd: Number(row[3]) || Number(row[1]) || 1,
    title: String(row[4] || '')
  }));
  if (level === 'livro') blocks = mergeToBookLevel(blocks);
  if (level === 'paragrafos') blocks = splitToParagraphs(blocks);
  blocks = blocks.slice(0, 60);

  const edits = readArgumentMapEdits(b);
  const out = [];
  let previousRole = '';
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
    const evidence = await blockEvidence(b, block);
    const classified = classifyRole(block, evidence, i, previousRole);
    previousRole = classified.role;
    const id = blockId(b, block.chapterStart, block.verseStart,
      block.chapterEnd, block.verseEnd);
    const edit = edits[id] || {};
    const relation = evidence.connectives[0]
      ? `${evidence.connectives[0].functionLabel} (${evidence.connectives[0].lemma})`
      : '';
    out.push({
      id,
      index: i,
      book: b,
      ...block,
      label: rangeLabel(b, block),
      autoTitle: block.title,
      title: edit.title || block.title,
      autoRole: classified.role,
      role: ARGUMENT_ROLES[edit.role] ? edit.role : classified.role,
      roleReason: classified.reason,
      edited: Boolean(edit.title || edit.role || edit.note),
      note: edit.note || '',
      relation,
      evidence
    });
  }
  return {
    available: true, book: b, bookName: getBookName(b), level,
    blocks: out, missingMessage: ''
  };
}

/** Exporta o mapa como roteiro de ensino num Estudo/Nota salvo. */
export async function exportArgumentMapToStudy(book, blocks) {
  const bookName = getBookName(book);
  const lines = (Array.isArray(blocks) ? blocks : []).map((block, i) => {
    const role = ARGUMENT_ROLES[block.role]
      ? ARGUMENT_ROLES[block.role].label : block.role;
    const parts = [
      `${i + 1}. [${role}] ${block.label} — ${block.title || 'Sem título'}`
    ];
    if (block.relation) parts.push(`   Relação: ${block.relation}`);
    if (block.evidence && block.evidence.questions.length) {
      parts.push(`   Perguntas: ${block.evidence.questions.map((q) => q.refPt).join(', ')}`);
    }
    if (block.note) parts.push(`   Minha nota: ${block.note}`);
    return parts.join('\n');
  });
  const saved = await saveExegesisNote({
    title: `Roteiro de ensino — Mapa de Argumento de ${bookName}`,
    body: `Mapa de Argumento de ${bookName} (divisão automática editável; papéis são modelo de organização, não fato).\n\n${lines.join('\n\n')}`,
    tags: ['mapa-de-argumento', 'roteiro'],
    anchors: blocks && blocks[0] ? [{
      type: 'verse',
      resourceKind: 'bible',
      book: Number(book) || 1,
      chapter: blocks[0].chapterStart,
      verse: blocks[0].verseStart,
      label: blocks[0].label
    }] : []
  });
  return saved;
}

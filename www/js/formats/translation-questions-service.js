/**
 * Motor de Perguntas de Tradução (Item 23 do plano das 24
 * ferramentas, 19/12/2026).
 *
 * Perguntas reais do versículo vindas das fontes instaladas —
 * notas unfoldingWord e observações HOTTP (UBS) — com a fonte
 * rotulada em cada item. Regra rígida: sem fonte de perguntas para
 * o versículo, a lista volta vazia e a tela declara honestamente;
 * nenhuma pergunta é inventada. Nota unfoldingWord sem pergunta só
 * entra se o recurso/título indicar questão de tradução, e entra
 * rotulada como nota, não como pergunta. A consulta ULT/UST entra
 * como evidência de como o unfoldingWord resolveu (texto de
 * consulta, nunca citação padrão). A decisão pessoal do Fabio é
 * salva como nota/estudo com âncora no versículo.
 */
import { formatReference } from '../core/canon.js';
import { uwNotasDoVersiculo, ubsHottpDoVersiculo } from './fontes-novas-service.js';
import { getConsultaDoVersiculo } from './consulta-ponto14-service.js';
import { getMaculaVerseBundle } from './macula-service.js';
import { saveExegesisNote } from './verse-user-data.js';

function withTimeout(promise, fallback, ms = 12000) {
  return Promise.race([
    promise,
    new Promise((resolve) => { setTimeout(() => resolve(fallback), ms); })
  ]);
}

function stripHtml(html) {
  return String(html || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const QUESTION_HINT = /pergunta|quest|tradu|translation|how should|como (deve|traduz)/i;

/**
 * Perguntas/questões do versículo + evidência gramatical e consulta.
 * Cada fonte degrada sozinha com o erro em pt-BR.
 */
export async function getTranslationQuestions({ book = 1, chapter = 1, verse = 1 } = {}) {
  const b = Number(book) || 1;
  const c = Math.max(1, Number(chapter) || 1);
  const v = Math.max(1, Number(verse) || 1);
  const [uw, hottpRows, consultaRows, bundle] = await Promise.all([
    withTimeout(uwNotasDoVersiculo(b, c, v, 60, 0)
      .catch((err) => ({ __error: String((err && err.message) || err || '') })),
    { __error: 'tempo esgotado' }),
    withTimeout(ubsHottpDoVersiculo(b, c, v)
      .catch((err) => ({ __error: String((err && err.message) || err || '') })),
    { __error: 'tempo esgotado' }),
    withTimeout(getConsultaDoVersiculo(b, c, v)
      .catch((err) => ({ __error: String((err && err.message) || err || '') })),
    { __error: 'tempo esgotado' }),
    withTimeout(getMaculaVerseBundle(b, c, v).catch(() => null), null)
  ]);

  const questions = [];
  let uwNotesTotal = 0;
  if (uw && !uw.__error && Array.isArray(uw.items)) {
    uwNotesTotal = Number(uw.total) || uw.items.length;
    for (const item of uw.items) {
      const title = stripHtml(item.titulo);
      const body = stripHtml(item.corpo);
      const isQuestion = body.includes('?') || title.includes('?');
      const isTranslationIssue = QUESTION_HINT.test(
        `${item.recurso || ''} ${title}`
      );
      if (!isQuestion && !isTranslationIssue) continue;
      questions.push({
        id: `uw-${questions.length}`,
        kind: isQuestion ? 'pergunta' : 'nota',
        source: `unfoldingWord${item.recurso ? ` · ${item.recurso}` : ''}`,
        title: title || (isQuestion ? 'Pergunta de tradução' : 'Nota de tradução'),
        body,
        language: item.idioma || ''
      });
    }
  }
  if (Array.isArray(hottpRows)) {
    for (const row of hottpRows) {
      const body = [row.observacao_pt, row.sugestao_pt]
        .map(stripHtml).filter(Boolean).join(' ');
      if (!body) continue;
      questions.push({
        id: `hottp-${questions.length}`,
        kind: 'observacao',
        source: 'HOTTP (UBS)',
        title: stripHtml(row.referencia_pt) || 'Observação de tradução HOTTP',
        body,
        language: 'pt-BR'
      });
    }
  }

  const tokens = bundle && bundle.available && Array.isArray(bundle.tokens)
    ? bundle.tokens.filter((t) => !t.isImplicit).map((t) => ({
      surface: t.surface, lemma: t.lemma, translit: t.translit,
      strong: t.strong, posPt: t.posPt, morphPt: t.morphPt,
      gloss: t.glossDisplay || ''
    }))
    : [];

  return {
    book: b, chapter: c, verse: v,
    refPt: formatReference(b, c, v),
    questions,
    uwError: uw && uw.__error ? uw.__error : '',
    uwNotesTotal,
    hottpError: hottpRows && hottpRows.__error ? hottpRows.__error : '',
    consultaError: consultaRows && consultaRows.__error
      ? consultaRows.__error : '',
    consulta: Array.isArray(consultaRows) ? consultaRows.map((row) => ({
      texto: row.texto, faixa: row.faixa,
      conteudo: stripHtml(row.conteudo)
    })).filter((row) => row.conteudo) : [],
    originalText: bundle && bundle.available ? bundle.originalText : '',
    tokens
  };
}

/** Salva decisão + justificativa como nota/estudo ancorada. */
export async function saveTranslationDecision({
  book, chapter, verse, question, decision, justification
}) {
  const refPt = formatReference(book, chapter, verse);
  const body = [
    `Pergunta de tradução — ${refPt}`,
    '',
    `Fonte: ${question.source}`,
    question.title,
    question.body,
    '',
    `Minha decisão: ${decision}`,
    justification ? `Justificativa: ${justification}` : ''
  ].filter((line) => line !== '').join('\n');
  return saveExegesisNote({
    title: `Decisão de tradução — ${refPt}`,
    body,
    tags: ['perguntas-de-traducao'],
    anchors: [{
      type: 'verse',
      resourceKind: 'bible',
      book: Number(book) || 1,
      chapter: Number(chapter) || 1,
      verse: Number(verse) || 1,
      label: refPt,
      quote: String(question.title || '').slice(0, 320)
    }]
  });
}

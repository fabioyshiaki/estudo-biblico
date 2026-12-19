/**
 * Motor de tempos verbais e aspecto (N5 do Lote 10, Fase 2,
 * 19/12/2026).
 *
 * Lê os tokens do capítulo/perícope na base do Texto Original
 * (via original-lexicon-analytics.js) e classifica cada verbo numa
 * categoria nomeada com cor semântica e abreviação — cor nunca é o
 * único sinal. Perfil estatístico do trecho e pontos de ruptura
 * (mudança de plano: narrativa → ordem, narrativa → estado etc.).
 *
 * Selos: morfologia verbal da base = Fato; papel discursivo
 * (plano principal × pano de fundo) = Inferência declarada.
 */
import {
  getChapterTokens, getLexiconDbStatus, initPtCacheSafe
} from './original-lexicon-analytics.js';

export const ASPECT_CATEGORIES = Object.freeze({
  // Novo Testamento (grego)
  aoristo: {
    id: 'aoristo', label: 'Aoristo (linha narrativa)', abbr: 'AOR',
    color: '#2c5f8a', role: 'ação vista como um todo; costuma carregar a linha principal da narrativa'
  },
  imperfeito: {
    id: 'imperfeito', label: 'Imperfeito (pano de fundo)', abbr: 'IMPF',
    color: '#047857', role: 'ação em curso no passado; costuma pintar o pano de fundo'
  },
  presente: {
    id: 'presente', label: 'Presente (processo/destaque)', abbr: 'PRES',
    color: '#b45309', role: 'processo em andamento ou destaque do momento'
  },
  perfeito: {
    id: 'perfeito', label: 'Perfeito/Mais-que-perfeito (estado)', abbr: 'PERF',
    color: '#6d28d9', role: 'estado resultante de ação anterior'
  },
  ordem: {
    id: 'ordem', label: 'Imperativo/Subjuntivo (ordem/exortação)', abbr: 'IMP',
    color: '#9e2626', role: 'ordem, pedido, exortação ou finalidade'
  },
  futuro: {
    id: 'futuro', label: 'Futuro', abbr: 'FUT',
    color: '#b45309', role: 'projeção para depois do momento da fala'
  },
  // Antigo Testamento (hebraico)
  narrativa: {
    id: 'narrativa', label: 'Wayyiqtol/Perfeito (narrativa)', abbr: 'WAY',
    color: '#2c5f8a', role: 'cadeia narrativa principal (wayyiqtol) e fato concluído (qatal)'
  },
  incompleto: {
    id: 'incompleto', label: 'Imperfeito/Yiqtol (incompleto/modal)', abbr: 'YIQ',
    color: '#047857', role: 'ação incompleta, habitual, futura ou modal'
  },
  participio: {
    id: 'participio', label: 'Particípio (contínuo/estado)', abbr: 'PTCP',
    color: '#6d28d9', role: 'ação contínua ou estado, sem tempo próprio'
  },
  ordemAt: {
    id: 'ordemAt', label: 'Imperativo/Jussivo/Coortativo (ordem)', abbr: 'IMP',
    color: '#9e2626', role: 'ordem, desejo ou decisão ("façamos")'
  },
  infinitivo: {
    id: 'infinitivo', label: 'Infinitivo', abbr: 'INF',
    color: '#5a616a', role: 'forma nominal do verbo (construto/absoluto)'
  },
  naoFinito: {
    id: 'naoFinito', label: 'Particípio/Infinitivo', abbr: 'PTCP/INF',
    color: '#5a616a', role: 'forma não finita: depende do verbo principal'
  },
  outro: {
    id: 'outro', label: 'Outra forma verbal', abbr: 'VB',
    color: '#5a616a', role: 'forma registrada na base sem categoria de aspecto acima'
  }
});

function clean(value) {
  return String(value || '').toLowerCase().replace(/[^a-z]/g, '');
}

/** Classifica um token verbal (resumo) na categoria de aspecto. */
export function classifyVerb(token) {
  if (!token) return ASPECT_CATEGORIES.outro;
  const mood = clean(token.mood);
  const tense = clean(token.stemOrTense);
  const isOt = Number(token.book) <= 39;

  if (isOt) {
    if (mood.includes('wayyiqtol') || mood.includes('sequentialimperfect')) {
      return { ...ASPECT_CATEGORIES.narrativa, abbr: 'WAY' };
    }
    if (mood === 'qatal' || mood.includes('perfect') && !mood.includes('sequential')) {
      return { ...ASPECT_CATEGORIES.narrativa, abbr: 'QAT' };
    }
    if (mood.includes('weqatal') || mood.includes('sequentialperfect')) {
      return { ...ASPECT_CATEGORIES.incompleto, abbr: 'WEQ' };
    }
    if (mood === 'yiqtol' || mood.includes('imperfect')) {
      return { ...ASPECT_CATEGORIES.incompleto, abbr: 'YIQ' };
    }
    if (mood.includes('participle')) return ASPECT_CATEGORIES.participio;
    if (mood.includes('imperative') || mood.includes('jussive')
      || mood.includes('cohortative')) {
      return {
        ...ASPECT_CATEGORIES.ordemAt,
        abbr: mood.includes('jussive') ? 'JUS'
          : mood.includes('cohortative') ? 'COOR' : 'IMP'
      };
    }
    if (mood.includes('infinitive')) return ASPECT_CATEGORIES.infinitivo;
    return ASPECT_CATEGORIES.outro;
  }

  if (mood.includes('imperative')) return { ...ASPECT_CATEGORIES.ordem, abbr: 'IMP' };
  if (mood.includes('subjunctive')) return { ...ASPECT_CATEGORIES.ordem, abbr: 'SUBJ' };
  if (mood.includes('optative')) return { ...ASPECT_CATEGORIES.ordem, abbr: 'OPT' };
  if (mood.includes('participle')) {
    return { ...ASPECT_CATEGORIES.naoFinito, abbr: 'PTCP' };
  }
  if (mood.includes('infinitive')) {
    return { ...ASPECT_CATEGORIES.naoFinito, abbr: 'INF' };
  }
  if (tense.includes('aorist')) return ASPECT_CATEGORIES.aoristo;
  if (tense.includes('imperfect')) return ASPECT_CATEGORIES.imperfeito;
  if (tense.includes('pluperfect')) {
    return { ...ASPECT_CATEGORIES.perfeito, abbr: 'MQP' };
  }
  if (tense.includes('perfect')) return ASPECT_CATEGORIES.perfeito;
  if (tense.includes('future')) return ASPECT_CATEGORIES.futuro;
  if (tense.includes('present')) return ASPECT_CATEGORIES.presente;
  return ASPECT_CATEGORIES.outro;
}

const RUPTURE_TARGETS = new Set(['ordem', 'ordemAt', 'perfeito', 'presente']);

/**
 * Perfil verbal do capítulo ou perícope.
 * startVerse/endVerse 0 = capítulo inteiro.
 */
export async function analyzeVerbalAspect({
  book = 41, chapter = 1, startVerse = 0, endVerse = 0
} = {}) {
  await initPtCacheSafe();
  const status = await getLexiconDbStatus();
  const b = Number(book) || 41;
  const c = Number(chapter) || 1;
  const start = Math.max(0, Number(startVerse) || 0);
  const end = Math.max(0, Number(endVerse) || 0);
  const base = {
    available: status.available,
    expectedPath: status.expectedPath,
    book: b, chapter: c, startVerse: start, endVerse: end,
    isRtl: b <= 39,
    totalVerbs: 0,
    profile: [],
    transitions: [],
    verses: []
  };
  if (!status.available) return base;

  const tokens = await getChapterTokens(b, c);
  const inRange = tokens.filter((t) => (!start || t.verse >= start)
    && (!end || t.verse <= end));

  const versesByNum = new Map();
  for (const tok of inRange) {
    if (!versesByNum.has(tok.verse)) {
      versesByNum.set(tok.verse, { verse: tok.verse, tokens: [], verbs: [] });
    }
    const entry = versesByNum.get(tok.verse);
    entry.tokens.push(tok);
    if (tok.posKind === 'verb') {
      const category = classifyVerb(tok);
      const verb = { ...tok, category };
      entry.verbs.push(verb);
      tok.category = category;
    }
  }
  base.verses = [...versesByNum.values()].sort((x, y) => x.verse - y.verse);

  const verbs = base.verses.flatMap((v) => v.verbs);
  base.totalVerbs = verbs.length;

  const counts = new Map();
  for (const verb of verbs) {
    const id = verb.category.id;
    if (!counts.has(id)) counts.set(id, { category: verb.category, count: 0 });
    counts.get(id).count += 1;
  }
  base.profile = [...counts.values()]
    .sort((x, y) => y.count - x.count)
    .map((entry) => ({
      ...entry,
      pct: verbs.length ? Math.round((entry.count / verbs.length) * 100) : 0
    }));

  // Pontos de ruptura: verbo finito muda de plano em relação ao
  // anterior (ex.: indicativo narrativo → imperativo em Rm 12:1).
  const finite = verbs.filter((v) => !['naoFinito', 'participio', 'infinitivo', 'outro']
    .includes(v.category.id));
  for (let i = 1; i < finite.length; i += 1) {
    const prev = finite[i - 1];
    const cur = finite[i];
    if (prev.category.id === cur.category.id) continue;
    const isRupture = RUPTURE_TARGETS.has(cur.category.id)
      || (cur.category.id === 'aoristo' && prev.category.id === 'imperfeito')
      || (cur.category.id === 'narrativa' && prev.category.id === 'incompleto');
    if (!isRupture) continue;
    base.transitions.push({
      book: cur.book, chapter: cur.chapter, verse: cur.verse,
      from: prev.category, to: cur.category,
      verb: cur,
      label: `${cur.refPt} muda de ${prev.category.label} para ${cur.category.label} (${cur.surface}, ${cur.lemma})`
    });
  }
  return base;
}

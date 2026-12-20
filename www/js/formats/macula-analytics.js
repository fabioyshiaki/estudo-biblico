/**
 * Análises do Texto Original (lote A25b): ocorrências, sinônimos,
 * domínios semânticos, gramática e condicionais, extraídos de
 * macula-service.js com corpos idênticos. Estatísticas/citações de
 * Falantes e o texto de apoio ficaram no serviço original (pausa
 * vigente e dependência do bundle, sem ciclo de imports).
 * Entrada: escopo/livros. Saída: agregações somente leitura.
 */

import { formatReference, getBookName } from '../core/canon.js';
import { runQuery, safeJsonParse, sanitizeBook, sanitizePosInt } from './macula-db-client.js';
import { enrichConditional } from './macula-enrichment.js';
import { initMaculaPtCache } from './macula-pt-cache.js';
import { formatGlossByDisplayMode, translateBinyanPt, translateDiffKindPt, translateLouwNidaDomainPt, translateMoodPt, translateSdbhDomainPt, translateTensePt, translateVoicePt } from './macula-pt-labels.js';

export async function searchMaculaOccurrences({
  strong = '',
  lemma = '',
  senseId = '',
  lnCode = '',
  domainCode = '',
  book = 0,
  testament = '',
  edition = '',
  limit = 120
} = {}) {
  await initMaculaPtCache();
  const clauses = [];
  const params = [];

  if (edition) {
    clauses.push('edition = ?');
    params.push(String(edition).toUpperCase());
  } else if (testament === 'OT' || (book > 0 && book <= 39)) {
    clauses.push("edition = 'WLC'");
  } else if (testament === 'NT' || book >= 40) {
    clauses.push("edition = 'SBLGNT'");
  } else {
    clauses.push("edition IN ('WLC', 'SBLGNT')");
  }

  if (book >= 1 && book <= 66) {
    clauses.push('book = ?');
    params.push(Number(book));
  }
  if (strong) {
    clauses.push('strong = ?');
    params.push(String(strong).trim().toUpperCase());
  }
  if (lemma) {
    clauses.push('lemma = ?');
    params.push(String(lemma).trim());
  }
  if (senseId) {
    clauses.push('sense_id = ?');
    params.push(String(senseId).trim());
  }
  if (lnCode) {
    clauses.push('ln_code = ?');
    params.push(String(lnCode).trim());
  }
  if (domainCode) {
    clauses.push('domain_code LIKE ?');
    params.push(`${String(domainCode).trim()}%`);
  }

  if (clauses.length <= 1) return [];

  const safeLimit = Math.max(1, Math.min(500, Number(limit) || 120));
  const rows = await runQuery(
    `SELECT id, testament, edition, book, chapter, verse, pos_idx, surface, normalized, lemma, translit,
            strong, pos, morph, stem_or_tense, voice, mood, gram_case, person, number, gender,
            gloss_en, sense_id, sense_num, ln_code, domain_code
     FROM tokens
     WHERE ${clauses.join(' AND ')}
     ORDER BY book ASC, chapter ASC, verse ASC, pos_idx ASC
     LIMIT ?`,
    [...params, safeLimit]
  );

  return rows.map((r) => ({
    ...enrichToken(r),
    refPt: formatReference(r.book, r.chapter, r.verse)
  }));
}

export async function getGreekSynonymsForLemma(lemma) {
  await initMaculaPtCache();
  const clean = String(lemma || '').trim();
  if (!clean) return { lemma: '', groups: [], members: [] };

  const groupRows = await runQuery(
    'SELECT DISTINCT group_id FROM greek_synonyms WHERE lemma = ?',
    [clean]
  );
  if (!groupRows.length) {
    return { lemma: clean, groups: [], members: [] };
  }

  const groupIds = groupRows.map((g) => String(g.group_id));
  const ph = groupIds.map(() => '?').join(',');
  const memberRows = await runQuery(
    `SELECT group_id, lemma, strong, gloss_en, notes
     FROM greek_synonyms
     WHERE group_id IN (${ph})
     ORDER BY group_id ASC, lemma ASC`,
    groupIds
  );

  const uniqueLemmas = Array.from(new Set(memberRows.map((m) => String(m.lemma)).filter(Boolean)));
  const freqByLemma = new Map();
  if (uniqueLemmas.length) {
    const lPh = uniqueLemmas.map(() => '?').join(',');
    const freqRows = await runQuery(
      `SELECT lemma, COUNT(*) AS cnt
       FROM tokens
       WHERE edition = 'SBLGNT' AND lemma IN (${lPh})
       GROUP BY lemma`,
      uniqueLemmas
    );
    for (const f of freqRows) {
      freqByLemma.set(String(f.lemma), Number(f.cnt) || 0);
    }
  }

  return {
    lemma: clean,
    groups: groupIds,
    members: memberRows.map((m) => {
      const gInfo = formatGlossByDisplayMode(m.gloss_en);
      return {
        groupId: String(m.group_id || ''),
        lemma: String(m.lemma || ''),
        strong: String(m.strong || ''),
        glossEn: gInfo.orig,
        glossDisplay: gInfo.combined,
        notes: String(m.notes || ''),
        ntCount: freqByLemma.get(String(m.lemma)) || 0
      };
    })
  };
}

export async function getSemanticDomainProfile({ books = [], limit = 25 } = {}) {
  const validBooks = Array.isArray(books) ? books.map(sanitizeBook).filter(Boolean) : [];
  if (!validBooks.length) return [];

  const ph = validBooks.map(() => '?').join(',');
  const safeLimit = Math.max(5, Math.min(93, Number(limit) || 25));
  const isOTOnly = validBooks.every((b) => b <= 39);
  const isNTOnly = validBooks.every((b) => b >= 40);

  if (isNTOnly) {
    const rows = await runQuery(
      `SELECT CAST(ln_code AS INTEGER) AS dom_num, COUNT(*) AS cnt
       FROM tokens
       WHERE edition = 'SBLGNT' AND book IN (${ph})
         AND ln_code IS NOT NULL AND ln_code != ''
       GROUP BY dom_num
       HAVING dom_num BETWEEN 1 AND 93
       ORDER BY cnt DESC
       LIMIT ?`,
      [...validBooks, safeLimit]
    );
    return rows.map((r) => {
      const code = String(r.dom_num);
      return {
        system: 'Louw-Nida',
        code,
        labelPt: translateLouwNidaDomainPt(code),
        count: Number(r.cnt) || 0
      };
    });
  }

  if (isOTOnly) {
    const rows = await runQuery(
      `SELECT SUBSTR(domain_code, 1, 6) AS dom_code, COUNT(*) AS cnt
       FROM tokens
       WHERE edition = 'WLC' AND book IN (${ph})
         AND domain_code IS NOT NULL AND domain_code != ''
       GROUP BY dom_code
       ORDER BY cnt DESC
       LIMIT ?`,
      [...validBooks, safeLimit]
    );
    return rows.map((r) => {
      const code = String(r.dom_code || '').trim();
      return {
        system: 'SDBH',
        code,
        labelPt: translateSdbhDomainPt(code) || 'Domínio SDBH',
        count: Number(r.cnt) || 0
      };
    });
  }

  const otBooks = validBooks.filter((b) => b <= 39);
  const ntBooks = validBooks.filter((b) => b >= 40);
  const [otList, ntList] = await Promise.all([
    otBooks.length ? getSemanticDomainProfile({ books: otBooks, limit: safeLimit }) : Promise.resolve([]),
    ntBooks.length ? getSemanticDomainProfile({ books: ntBooks, limit: safeLimit }) : Promise.resolve([])
  ]);
  return [...otList, ...ntList].sort((a, b) => b.count - a.count).slice(0, safeLimit);
}

export async function getGrammarProfile({ book = 45 } = {}) {
  const b = sanitizeBook(book);
  if (!b) return { book: 0, testament: 'NT', items: [], indicativeVsImperative: [] };

  if (b <= 39) {
    const rows = await runQuery(
      `SELECT stem_or_tense AS stem, COUNT(*) AS cnt
       FROM tokens
       WHERE edition = 'WLC' AND book = ? AND LOWER(pos) IN ('verb', 'v')
         AND stem_or_tense IS NOT NULL AND stem_or_tense != ''
       GROUP BY stem_or_tense
       ORDER BY cnt DESC`,
      [b]
    );
    return {
      book: b,
      bookName: getBookName(b),
      testament: 'OT',
      items: rows.map((r) => {
        const meta = translateBinyanPt(r.stem);
        return {
          key: String(r.stem || ''),
          labelPt: meta ? meta.label : String(r.stem || ''),
          summary: meta ? meta.summary : '',
          count: Number(r.cnt) || 0
        };
      }),
      indicativeVsImperative: []
    };
  }

  const [moodRows, chMoodRows, tenseRows, voiceRows] = await Promise.all([
    runQuery(
      `SELECT mood, COUNT(*) AS cnt
       FROM tokens
       WHERE edition = 'SBLGNT' AND book = ? AND mood IS NOT NULL AND mood != ''
       GROUP BY mood
       ORDER BY cnt DESC`,
      [b]
    ),
    runQuery(
      `SELECT chapter,
              SUM(CASE WHEN LOWER(mood) IN ('indicative', 'ind') THEN 1 ELSE 0 END) AS indicative_cnt,
              SUM(CASE WHEN LOWER(mood) IN ('imperative', 'impv', 'imp') THEN 1 ELSE 0 END) AS imperative_cnt
       FROM tokens
       WHERE edition = 'SBLGNT' AND book = ? AND mood IS NOT NULL AND mood != ''
       GROUP BY chapter
       ORDER BY chapter ASC`,
      [b]
    ),
    runQuery(
      `SELECT stem_or_tense AS tense, COUNT(*) AS cnt
       FROM tokens
       WHERE edition = 'SBLGNT' AND book = ? AND stem_or_tense IS NOT NULL AND stem_or_tense != ''
       GROUP BY stem_or_tense
       ORDER BY cnt DESC`,
      [b]
    ),
    runQuery(
      `SELECT voice, COUNT(*) AS cnt
       FROM tokens
       WHERE edition = 'SBLGNT' AND book = ? AND voice IS NOT NULL AND voice != ''
       GROUP BY voice
       ORDER BY cnt DESC`,
      [b]
    )
  ]);

  return {
    book: b,
    bookName: getBookName(b),
    testament: 'NT',
    items: moodRows.map((r) => ({
      key: String(r.mood || ''),
      labelPt: translateMoodPt(r.mood),
      count: Number(r.cnt) || 0
    })),
    tenses: tenseRows.map((r) => ({
      key: String(r.tense || ''),
      labelPt: translateTensePt(r.tense),
      count: Number(r.cnt) || 0
    })),
    voices: voiceRows.map((r) => ({
      key: String(r.voice || ''),
      labelPt: translateVoicePt(r.voice),
      count: Number(r.cnt) || 0
    })),
    indicativeVsImperative: chMoodRows.map((r) => ({
      chapter: Number(r.chapter) || 1,
      indicative: Number(r.indicative_cnt) || 0,
      imperative: Number(r.imperative_cnt) || 0
    }))
  };
}

export async function getNtConditionalsInScope({ books = [], condClass = 'all', limit = 200 } = {}) {
  await initMaculaPtCache();
  const clauses = [];
  const params = [];

  const validBooks = Array.isArray(books) ? books.map(sanitizeBook).filter((b) => b >= 40) : [];
  if (validBooks.length) {
    clauses.push(`book IN (${validBooks.map(() => '?').join(',')})`);
    params.push(...validBooks);
  }

  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const safeLimit = Math.max(1, Math.min(500, Number(limit) || 200));

  const fetchLimit = condClass && condClass !== 'all' ? Math.min(1200, safeLimit * 3) : safeLimit;
  const rows = await runQuery(
    `SELECT * FROM nt_conditionals
     ${whereSql}
     ORDER BY book ASC, chapter ASC, verse_start ASC
     LIMIT ?`,
    [...params, fetchLimit]
  );

  const enriched = rows.map(enrichConditional);
  if (condClass && condClass !== 'all') {
    return enriched.filter((c) => c.condClass === String(condClass)).slice(0, safeLimit);
  }
  return enriched.slice(0, safeLimit);
}

export async function getEditionDiffsInScope({ book = 0, chapter = 0, limit = 150 } = {}) {
  const clauses = [];
  const params = [];
  const b = sanitizeBook(book);
  if (b >= 40) {
    clauses.push('book = ?');
    params.push(b);
    if (chapter > 0) {
      clauses.push('chapter = ?');
      params.push(sanitizePosInt(chapter, 1));
    }
  }
  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const safeLimit = Math.max(1, Math.min(500, Number(limit) || 150));

  const rows = await runQuery(
    `SELECT * FROM edition_diffs
     ${whereSql}
     ORDER BY book ASC, chapter ASC, verse ASC
     LIMIT ?`,
    [...params, safeLimit]
  );

  return rows.map((d) => {
    const rawKind = String(d.diff_kind || 'wording');
    return {
      book: Number(d.book) || 0,
      chapter: Number(d.chapter) || 0,
      verse: Number(d.verse) || 0,
      refPt: formatReference(d.book, d.chapter, d.verse),
      sblgntText: String(d.sblgnt_text || ''),
      n1904Text: String(d.n1904_text || ''),
      sblgntOnly: safeJsonParse(d.sblgnt_only, []),
      n1904Only: safeJsonParse(d.n1904_only, []),
      diffKind: translateDiffKindPt(rawKind),
      diffKindRaw: rawKind
    };
  });
}

export function groupEnrichedTokensByLemma(enrichedTokens) {
  const byKey = new Map();
  for (const t of enrichedTokens) {
    const baseLemma = String(t.lemma || t.normalized || t.surface || '').trim();
    const key = `${baseLemma.toLowerCase()}|${String(t.strong || '').toUpperCase()}`;
    let entry = byKey.get(key);
    if (!entry) {
      entry = {
        key,
        testament: t.testament,
        edition: t.edition,
        lemma: baseLemma || t.surface,
        surface: t.surface,
        translit: t.translit,
        strong: t.strong,
        posPt: t.posPt,
        morphPt: t.morphPt,
        stemOrTensePt: t.stemOrTensePt,
        binyanSummary: t.binyanSummary,
        voicePt: t.voicePt,
        moodPt: t.moodPt,
        glossDisplay: t.glossDisplay,
        glossSecondary: t.glossSecondary,
        glossEn: t.glossEn,
        domainPt: t.domainPt,
        lnCode: t.lnCode,
        domainCode: t.domainCode,
        senseLabelPt: t.senseLabelPt,
        count: 0,
        occurrences: []
      };
      byKey.set(key, entry);
    }
    entry.count++;
    if (!entry.translit && t.translit) entry.translit = t.translit;
    if (!entry.glossDisplay && t.glossDisplay) entry.glossDisplay = t.glossDisplay;
    if (!entry.senseLabelPt && t.senseLabelPt) entry.senseLabelPt = t.senseLabelPt;
    if (entry.occurrences.length < 120) {
      entry.occurrences.push(t);
    }
  }
  return Array.from(byKey.values()).sort((a, b) => b.count - a.count || a.lemma.localeCompare(b.lemma, 'pt-BR'));
}

export async function getSemanticDomainItemsInScope({
  books = [],
  system = 'Louw-Nida',
  code = '',
  limit = 600
} = {}) {
  await initMaculaPtCache();
  const validBooks = Array.isArray(books) ? books.map(sanitizeBook).filter(Boolean) : [];
  const cleanCode = String(code || '').trim();
  if (!validBooks.length || !cleanCode) {
    return { totalCount: 0, words: [], occurrences: [] };
  }

  const safeLimit = Math.max(20, Math.min(2500, Number(limit) || 600));
  const isSdbh = String(system || '').toUpperCase() === 'SDBH';
  const filteredBooks = isSdbh
    ? validBooks.filter((b) => b <= 39)
    : validBooks.filter((b) => b >= 40);
  if (!filteredBooks.length) {
    return { totalCount: 0, words: [], occurrences: [] };
  }

  const ph = filteredBooks.map(() => '?').join(',');
  let rows = [];
  let totalCount = 0;

  if (isSdbh) {
    const likeCode = `${cleanCode}%`;
    const [cntRows, tokRows] = await Promise.all([
      runQuery(
        `SELECT COUNT(*) AS cnt
         FROM tokens
         WHERE edition = 'WLC' AND book IN (${ph})
           AND domain_code IS NOT NULL AND domain_code != ''
           AND domain_code LIKE ?`,
        [...filteredBooks, likeCode]
      ),
      runQuery(
        `SELECT id, testament, edition, book, chapter, verse, pos_idx, surface, normalized, lemma, translit,
                strong, pos, morph, stem_or_tense, voice, mood, gram_case, person, number, gender,
                gloss_en, sense_id, sense_num, ln_code, domain_code, core_domain, contextual_domain
         FROM tokens
         WHERE edition = 'WLC' AND book IN (${ph})
           AND domain_code IS NOT NULL AND domain_code != ''
           AND domain_code LIKE ?
         ORDER BY book ASC, chapter ASC, verse ASC, pos_idx ASC
         LIMIT ?`,
        [...filteredBooks, likeCode, safeLimit]
      )
    ]);
    totalCount = Number(cntRows && cntRows[0] && cntRows[0].cnt) || 0;
    rows = tokRows;
  } else {
    const domNum = Math.trunc(Number(cleanCode));
    if (!Number.isFinite(domNum) || domNum < 1 || domNum > 93) {
      return { totalCount: 0, words: [], occurrences: [] };
    }
    const [cntRows, tokRows] = await Promise.all([
      runQuery(
        `SELECT COUNT(*) AS cnt
         FROM tokens
         WHERE edition = 'SBLGNT' AND book IN (${ph})
           AND ln_code IS NOT NULL AND ln_code != ''
           AND CAST(ln_code AS INTEGER) = ?`,
        [...filteredBooks, domNum]
      ),
      runQuery(
        `SELECT id, testament, edition, book, chapter, verse, pos_idx, surface, normalized, lemma, translit,
                strong, pos, morph, stem_or_tense, voice, mood, gram_case, person, number, gender,
                gloss_en, sense_id, sense_num, ln_code, domain_code, core_domain, contextual_domain
         FROM tokens
         WHERE edition = 'SBLGNT' AND book IN (${ph})
           AND ln_code IS NOT NULL AND ln_code != ''
           AND CAST(ln_code AS INTEGER) = ?
         ORDER BY book ASC, chapter ASC, verse ASC, pos_idx ASC
         LIMIT ?`,
        [...filteredBooks, domNum, safeLimit]
      )
    ]);
    totalCount = Number(cntRows && cntRows[0] && cntRows[0].cnt) || 0;
    rows = tokRows;
  }

  const occurrences = rows.map((r) => ({
    ...enrichToken(r),
    refPt: formatReference(r.book, r.chapter, r.verse)
  }));
  const words = groupEnrichedTokensByLemma(occurrences);

  return {
    totalCount: totalCount || occurrences.length,
    words,
    occurrences
  };
}

export async function getGrammarItemsInScope({
  book = 45,
  kind = 'tense',
  value = '',
  chapter = 0,
  limit = 600
} = {}) {
  await initMaculaPtCache();
  const b = sanitizeBook(book);
  if (!b) return { totalCount: 0, words: [], occurrences: [] };

  const safeLimit = Math.max(20, Math.min(2500, Number(limit) || 600));
  const cleanVal = String(value || '').trim();
  const edition = b <= 39 ? 'WLC' : 'SBLGNT';
  let whereSql = '';
  let params = [];

  if (kind === 'binyan' && b <= 39 && cleanVal) {
    whereSql = `edition = 'WLC' AND book = ? AND LOWER(pos) IN ('verb', 'v') AND stem_or_tense = ?`;
    params = [b, cleanVal];
  } else if (kind === 'tense' && b >= 40 && cleanVal) {
    whereSql = `edition = 'SBLGNT' AND book = ? AND stem_or_tense = ?`;
    params = [b, cleanVal];
  } else if (kind === 'voice' && b >= 40 && cleanVal) {
    whereSql = `edition = 'SBLGNT' AND book = ? AND voice = ?`;
    params = [b, cleanVal];
  } else if (kind === 'chapter_mood' && b >= 40 && Number(chapter) > 0) {
    whereSql = `edition = 'SBLGNT' AND book = ? AND chapter = ? AND LOWER(mood) IN ('indicative', 'ind', 'imperative', 'impv', 'imp')`;
    params = [b, sanitizePosInt(chapter, 1)];
  } else if (kind === 'mood' && b >= 40 && cleanVal) {
    whereSql = `edition = 'SBLGNT' AND book = ? AND mood = ?`;
    params = [b, cleanVal];
  } else {
    return { totalCount: 0, words: [], occurrences: [] };
  }

  const [cntRows, tokRows] = await Promise.all([
    runQuery(`SELECT COUNT(*) AS cnt FROM tokens WHERE ${whereSql}`, params),
    runQuery(
      `SELECT id, testament, edition, book, chapter, verse, pos_idx, surface, normalized, lemma, translit,
              strong, pos, morph, stem_or_tense, voice, mood, gram_case, person, number, gender,
              gloss_en, sense_id, sense_num, ln_code, domain_code, core_domain, contextual_domain
       FROM tokens
       WHERE ${whereSql}
       ORDER BY book ASC, chapter ASC, verse ASC, pos_idx ASC
       LIMIT ?`,
      [...params, safeLimit]
    )
  ]);

  const totalCount = Number(cntRows && cntRows[0] && cntRows[0].cnt) || 0;
  const occurrences = tokRows.map((r) => ({
    ...enrichToken(r),
    refPt: formatReference(r.book, r.chapter, r.verse)
  }));
  const words = groupEnrichedTokensByLemma(occurrences);

  return {
    edition,
    totalCount: totalCount || occurrences.length,
    words,
    occurrences
  };
}

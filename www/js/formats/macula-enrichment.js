/**
 * Enriquecimento de tokens do Texto Original (lote A25b): morfologia,
 * condicionais, referências resolvidas e participantes/quadros, extraídos
 * de macula-service.js com corpos idênticos. As funções de Falantes
 * ficaram no serviço original (pausa vigente, sem mexer).
 * Entrada: linhas cruas do banco. Saída: objetos enriquecidos em pt-BR.
 */

import { formatReference } from '../core/canon.js';
import { canonicalRefKey, expandIdLookupCandidates, isUnspecifiedSentinelRef, parseMaculaIdCoords, runQuery, safeJsonParse } from './macula-db-client.js';
import { cleanClauseJsonText, formatConditionalNoteByDisplayMode, formatGlossByDisplayMode, formatSenseLabelPt, formatTokenMorphPt, getConditionalMetaPt, getParticipantColor, inferConditionalClassFromGreek, parseSemanticFramePt, translateAdjunctPt, translateBinyanPt, translateCaseOrStatePt, translateConditionalIllocutionPt, translateConditionalTimePt, translateMoodPt, translatePosPt, translateSemanticDomainPt, translateTensePt, translateVoicePt } from './macula-pt-labels.js';

export function enrichToken(row) {
  const isOT = row.testament === 'OT';
  const binyanMeta = isOT ? translateBinyanPt(row.stem_or_tense) : null;
  const frameEntries = parseSemanticFramePt(row.semantic_frame);
  const domainPt = translateSemanticDomainPt(row);
  const adjunctPt = translateAdjunctPt(row.adjunct_type);
  const senseLabelPt = formatSenseLabelPt(row);

  const rawSurface = String(row.surface || '').trim();
  const lemma = String(row.lemma || '').trim();
  const normalized = String(row.normalized || '').trim();
  const isImplicit = !rawSurface || (rawSurface.startsWith('(') && rawSurface.endsWith(')'));
  const displaySurface = rawSurface
    || (lemma ? `(${lemma})` : (normalized ? `(${normalized})` : '—'));

  const glossInfo = formatGlossByDisplayMode(row.gloss_en);

  return {
    id: String(row.id || ''),
    canonicalId: canonicalRefKey(row.id),
    testament: String(row.testament || (isOT ? 'OT' : 'NT')),
    edition: String(row.edition || ''),
    book: Number(row.book) || 0,
    chapter: Number(row.chapter) || 0,
    verse: Number(row.verse) || 0,
    posIdx: Number(row.pos_idx) || 0,
    surface: displaySurface,
    rawSurface,
    isImplicit,
    normalized,
    lemma,
    translit: String(row.translit || ''),
    strong: String(row.strong || ''),
    strongExt: String(row.strong_ext || ''),
    pos: String(row.pos || ''),
    posPt: translatePosPt(row.pos),
    morph: String(row.morph || ''),
    morphPt: formatTokenMorphPt(row),
    stemOrTense: String(row.stem_or_tense || ''),
    stemOrTensePt: isOT
      ? (binyanMeta ? binyanMeta.label : '')
      : translateTensePt(row.stem_or_tense),
    binyanSummary: binyanMeta ? binyanMeta.summary : '',
    voice: String(row.voice || ''),
    voicePt: translateVoicePt(row.voice),
    mood: String(row.mood || ''),
    moodPt: translateMoodPt(row.mood),
    gramCase: String(row.gram_case || ''),
    gramCasePt: translateCaseOrStatePt(row.gram_case),
    person: String(row.person || ''),
    number: String(row.number || ''),
    gender: String(row.gender || ''),
    glossEn: glossInfo.orig,
    glossPt: glossInfo.pt,
    glossDisplay: glossInfo.display,
    glossSecondary: glossInfo.secondary,
    glossCombined: glossInfo.combined,
    glossDisplayMode: glossInfo.mode,
    senseId: String(row.sense_id || ''),
    senseNum: String(row.sense_num || ''),
    senseLabelPt,
    lnCode: String(row.ln_code || ''),
    domainCode: String(row.domain_code || ''),
    domainPt,
    coreDomain: String(row.core_domain || ''),
    contextualDomain: String(row.contextual_domain || ''),
    semanticFrame: String(row.semantic_frame || ''),
    frameEntries,
    subjRef: String(row.subj_ref || ''),
    participantRef: String(row.participant_ref || ''),
    ketivQere: String(row.ketiv_qere || ''),
    adjunctType: String(row.adjunct_type || ''),
    adjunctPt,
    synonymGroup: String(row.synonym_group || ''),
    quoteDepth: Number(row.quote_depth) || 0,
    resolvedRefs: [],
    participantKeys: [],
    participantColor: '',
    participantSoft: '',
    participantBorder: '',
    participantBadge: ''
  };
}

export function enrichConditional(row) {
  const protasisText = cleanClauseJsonText(row.protasis_text);
  const apodosisText = cleanClauseJsonText(row.apodosis_text);
  const resolvedClass = inferConditionalClassFromGreek(row.cond_class, protasisText, apodosisText);
  const clsMeta = getConditionalMetaPt(resolvedClass);
  const rawTime = String(row.time_orientation || '');
  const rawForce = String(row.illocutionary_force || '');
  const noteInfo = formatConditionalNoteByDisplayMode(row.notes);

  return {
    id: Number(row.id) || 0,
    sourceId: String(row.source_id || ''),
    book: Number(row.book) || 0,
    chapter: Number(row.chapter) || 0,
    verseStart: Number(row.verse_start) || 0,
    verseEnd: Number(row.verse_end) || 0,
    refPt: row.verse_end > row.verse_start
      ? `${formatReference(row.book, row.chapter, row.verse_start)}–${row.verse_end}`
      : formatReference(row.book, row.chapter, row.verse_start),
    refLabel: String(row.ref_label || ''),
    condClass: clsMeta.id,
    classLabelPt: clsMeta.label,
    classShortPt: clsMeta.shortLabel,
    classColor: clsMeta.color,
    translationHintPt: clsMeta.translationHint,
    explanationPt: clsMeta.explanation,
    probability: String(row.probability || ''),
    timeOrientation: rawTime,
    timeOrientationPt: translateConditionalTimePt(rawTime),
    illocutionaryForce: rawForce,
    illocutionaryForcePt: translateConditionalIllocutionPt(rawForce),
    protasisTokenIds: safeJsonParse(row.protasis_token_ids, []),
    apodosisTokenIds: safeJsonParse(row.apodosis_token_ids, []),
    protasisText,
    apodosisText,
    notes: noteInfo.orig,
    notesPurePt: noteInfo.pt,
    notesPt: noteInfo.display,
    notesSecondary: noteInfo.secondary,
    notesCombined: noteInfo.combined,
    notesDisplayMode: noteInfo.mode
  };
}

export function enrichNonConditional(row) {
  const catInfo = formatConditionalNoteByDisplayMode(row.category);
  const noteInfo = formatConditionalNoteByDisplayMode(row.notes);
  return {
    id: Number(row.id) || 0,
    sourceId: String(row.source_id || ''),
    book: Number(row.book) || 0,
    chapter: Number(row.chapter) || 0,
    verseStart: Number(row.verse_start) || 0,
    verseEnd: Number(row.verse_end) || 0,
    refPt: formatReference(row.book, row.chapter, row.verse_start),
    category: catInfo.orig,
    categoryPrimary: catInfo.display,
    categorySecondary: catInfo.secondary,
    categoryPt: catInfo.combined,
    tokenIds: safeJsonParse(row.token_ids, []),
    greekText: cleanClauseJsonText(row.greek_text),
    notes: noteInfo.orig,
    notesPurePt: noteInfo.pt,
    notesPt: noteInfo.display,
    notesSecondary: noteInfo.secondary,
    notesCombined: noteInfo.combined,
    notesDisplayMode: noteInfo.mode
  };
}

export async function resolveVerseReferencesMap(tokens, edition) {
  const refLookup = new Map();

  const registerLocal = (tok) => {
    const rec = {
      id: tok.id,
      canonicalKey: canonicalRefKey(tok.id),
      book: tok.book,
      chapter: tok.chapter,
      verse: tok.verse,
      surface: tok.surface,
      lemma: tok.lemma,
      glossEn: tok.glossEn,
      glossDisplay: tok.glossCombined || tok.glossDisplay,
      refPt: formatReference(tok.book, tok.chapter, tok.verse)
    };
    refLookup.set(tok.id, rec);
    if (rec.canonicalKey) refLookup.set(rec.canonicalKey, rec);
    if (rec.canonicalKey.length === 12) {
      refLookup.set(rec.canonicalKey.slice(0, 11), rec);
    }
  };

  for (const tok of tokens) {
    registerLocal(tok);
  }

  const missingRawIds = new Set();
  for (const tok of tokens) {
    const rawList = [
      ...(tok.participantRef ? tok.participantRef.split(/[\s,;|]+/) : []),
      ...(tok.subjRef ? tok.subjRef.split(/[\s,;|]+/) : [])
    ];
    for (const fe of tok.frameEntries || []) {
      if (Array.isArray(fe.targetRefs)) {
        for (const r of fe.targetRefs) rawList.push(r);
      } else if (fe.targetRef) {
        rawList.push(fe.targetRef);
      }
    }
    for (const r of rawList) {
      const clean = String(r || '').trim();
      if (!clean || isUnspecifiedSentinelRef(clean)) continue;
      const ck = canonicalRefKey(clean);
      if (!ck) continue;
      if (!refLookup.has(clean) && !refLookup.has(ck)) {
        missingRawIds.add(clean);
      }
    }
  }

  if (missingRawIds.size > 0) {
    const candidateIds = new Set();
    for (const rawId of missingRawIds) {
      for (const cand of expandIdLookupCandidates(rawId)) {
        candidateIds.add(cand);
      }
    }

    const candArray = Array.from(candidateIds).slice(0, 240);
    if (candArray.length > 0) {
      const ph = candArray.map(() => '?').join(',');
      const rows = await runQuery(
        `SELECT id, book, chapter, verse, surface, lemma, normalized, gloss_en
         FROM tokens
         WHERE edition = ? AND id IN (${ph})`,
        [edition, ...candArray]
      );
      for (const r of rows) {
        const rawSurf = String(r.surface || '').trim();
        const lem = String(r.lemma || '').trim();
        const norm = String(r.normalized || '').trim();
        const surf = rawSurf || (lem ? `(${lem})` : (norm ? `(${norm})` : ''));
        const gInfo = formatGlossByDisplayMode(r.gloss_en);
        const rec = {
          id: String(r.id || ''),
          canonicalKey: canonicalRefKey(r.id),
          book: Number(r.book) || 0,
          chapter: Number(r.chapter) || 0,
          verse: Number(r.verse) || 0,
          surface: surf,
          lemma: lem,
          glossEn: gInfo.orig,
          glossDisplay: gInfo.combined,
          refPt: formatReference(r.book, r.chapter, r.verse)
        };
        refLookup.set(rec.id, rec);
        if (rec.canonicalKey) refLookup.set(rec.canonicalKey, rec);
        if (rec.canonicalKey.length === 12 && !refLookup.has(rec.canonicalKey.slice(0, 11))) {
          refLookup.set(rec.canonicalKey.slice(0, 11), rec);
        }
      }
    }
  }

  return refLookup;
}

export function describeResolvedRef(rawId, refLookup, currentBcv) {
  const clean = String(rawId || '').trim();
  if (isUnspecifiedSentinelRef(clean)) {
    return {
      rawId: clean,
      canonicalKey: '',
      resolved: true,
      isUnspecified: true,
      surface: '',
      glossEn: '',
      glossDisplay: '',
      book: 0,
      chapter: 0,
      verse: 0,
      refPt: '',
      sameVerse: true,
      displayName: 'Implícito / Não especificado'
    };
  }

  const ck = canonicalRefKey(clean);
  const hit = refLookup.get(clean) || refLookup.get(ck) || (ck.length === 12 ? refLookup.get(ck.slice(0, 11)) : null);

  if (hit) {
    const sameVerse = hit.book === currentBcv.book && hit.chapter === currentBcv.chapter && hit.verse === currentBcv.verse;
    const wordPart = hit.surface || hit.lemma || '';
    const gDisp = hit.glossDisplay || formatGlossByDisplayMode(hit.glossEn).combined;
    const glossPart = gDisp ? `"${gDisp}"` : '';
    const displayName = [wordPart, glossPart].filter(Boolean).join(' ') || hit.refPt;
    return {
      rawId: clean,
      canonicalKey: ck || clean,
      resolved: true,
      isUnspecified: false,
      surface: wordPart,
      glossEn: hit.glossEn,
      glossDisplay: gDisp,
      book: hit.book,
      chapter: hit.chapter,
      verse: hit.verse,
      refPt: sameVerse ? `v. ${hit.verse}` : hit.refPt,
      sameVerse,
      displayName
    };
  }

  const coords = parseMaculaIdCoords(clean);
  if (coords) {
    const sameVerse = coords.book === currentBcv.book && coords.chapter === currentBcv.chapter && coords.verse === currentBcv.verse;
    const refPt = formatReference(coords.book, coords.chapter, coords.verse);
    return {
      rawId: clean,
      canonicalKey: ck || clean,
      resolved: false,
      isUnspecified: false,
      surface: '',
      glossEn: '',
      glossDisplay: '',
      book: coords.book,
      chapter: coords.chapter,
      verse: coords.verse,
      refPt: sameVerse ? `v. ${coords.verse}` : refPt,
      sameVerse,
      displayName: sameVerse ? `Palavra #${coords.wordPos} (neste versículo)` : `${refPt} (palavra #${coords.wordPos})`
    };
  }

  return {
    rawId: clean,
    canonicalKey: ck || clean,
    resolved: false,
    isUnspecified: false,
    surface: clean,
    glossEn: '',
    glossDisplay: '',
    book: 0,
    chapter: 0,
    verse: 0,
    refPt: '',
    sameVerse: true,
    displayName: clean
  };
}

export function buildColoredParticipantsAndFrames(tokens, refLookup, currentBcv) {
  const participantMap = new Map();

  const ensureParticipant = (rawId) => {
    if (isUnspecifiedSentinelRef(rawId)) return null;
    const ck = canonicalRefKey(rawId);
    if (!ck) return null;
    let grp = participantMap.get(ck);
    if (!grp) {
      const info = describeResolvedRef(rawId, refLookup, currentBcv);
      if (info.isUnspecified) return null;
      grp = {
        refId: ck,
        rawId: String(rawId || '').trim(),
        badgeTag: '',
        color: '',
        softColor: '',
        borderColor: '',
        displayName: info.displayName,
        surface: info.surface,
        glossEn: info.glossEn,
        glossDisplay: info.glossDisplay,
        originRefPt: info.refPt,
        sameVerse: info.sameVerse,
        originBook: info.book,
        originChapter: info.chapter,
        originVerse: info.verse,
        tokenIds: [],
        surfaces: [],
        glosses: []
      };
      participantMap.set(ck, grp);
    }
    return grp;
  };

  for (const tok of tokens) {
    const refs = [
      ...(tok.participantRef ? tok.participantRef.split(/[\s,;|]+/) : []),
      ...(tok.subjRef ? tok.subjRef.split(/[\s,;|]+/) : [])
    ].map((s) => s.trim()).filter(Boolean);

    const tokGlossText = tok.glossCombined || tok.glossDisplay;

    for (const r of refs) {
      const grp = ensureParticipant(r);
      if (!grp) continue;
      if (!grp.tokenIds.includes(tok.id)) {
        grp.tokenIds.push(tok.id);
        if (tok.surface) grp.surfaces.push(tok.surface);
        if (tokGlossText && !grp.glosses.includes(tokGlossText)) {
          grp.glosses.push(tokGlossText);
        }
      }
      if (grp.sameVerse) {
        const originTok = tokens.find((t) => canonicalRefKey(t.id) === grp.refId);
        if (originTok && !grp.tokenIds.includes(originTok.id)) {
          grp.tokenIds.push(originTok.id);
        }
      }
    }

    for (const fe of tok.frameEntries || []) {
      const tRefs = Array.isArray(fe.targetRefs) && fe.targetRefs.length
        ? fe.targetRefs
        : (fe.targetRef ? [fe.targetRef] : []);
      for (const r of tRefs) {
        const grp = ensureParticipant(r);
        if (!grp) continue;
        if (grp.sameVerse) {
          const originTok = tokens.find((t) => canonicalRefKey(t.id) === grp.refId);
          if (originTok && !grp.tokenIds.includes(originTok.id)) {
            grp.tokenIds.push(originTok.id);
          }
        }
      }
    }
  }

  const participants = Array.from(participantMap.values())
    .sort((a, b) => b.tokenIds.length - a.tokenIds.length);

  participants.forEach((p, idx) => {
    const pal = getParticipantColor(idx);
    p.badgeTag = `P${idx + 1}`;
    p.color = pal.color;
    p.softColor = pal.soft;
    p.borderColor = pal.border;
  });

  for (const tok of tokens) {
    const rawRefs = [
      ...(tok.participantRef ? tok.participantRef.split(/[\s,;|]+/) : []),
      ...(tok.subjRef ? tok.subjRef.split(/[\s,;|]+/) : [])
    ].map((s) => s.trim()).filter(Boolean);

    const seenKeys = new Set();
    const resolvedRefs = [];

    for (const r of rawRefs) {
      if (isUnspecifiedSentinelRef(r)) {
        if (!seenKeys.has('__unspecified__')) {
          seenKeys.add('__unspecified__');
          resolvedRefs.push({
            refKey: '',
            badgeTag: '',
            isUnspecified: true,
            color: '#64748b',
            softColor: 'rgba(100, 116, 139, 0.12)',
            borderColor: 'rgba(100, 116, 139, 0.42)',
            displayName: 'Implícito / Não especificado',
            originRefPt: '',
            sameVerse: true,
            book: 0,
            chapter: 0,
            verse: 0
          });
        }
        continue;
      }

      const ck = canonicalRefKey(r);
      if (!ck || seenKeys.has(ck)) continue;
      seenKeys.add(ck);
      const grp = participantMap.get(ck);
      if (grp) {
        resolvedRefs.push({
          refKey: grp.refId,
          badgeTag: grp.badgeTag,
          isUnspecified: false,
          color: grp.color,
          softColor: grp.softColor,
          borderColor: grp.borderColor,
          displayName: grp.displayName,
          originRefPt: grp.originRefPt,
          sameVerse: grp.sameVerse,
          book: grp.originBook,
          chapter: grp.originChapter,
          verse: grp.originVerse
        });
      }
    }

    const linkedGroups = participants.filter((p) => p.tokenIds.includes(tok.id));
    tok.resolvedRefs = resolvedRefs;
    tok.participantKeys = linkedGroups.map((p) => p.refId);
    if (linkedGroups.length) {
      tok.participantColor = linkedGroups[0].color;
      tok.participantSoft = linkedGroups[0].softColor;
      tok.participantBorder = linkedGroups[0].borderColor;
      tok.participantBadge = linkedGroups[0].badgeTag;
    }
  }

  const frameRelations = [];
  for (const tok of tokens) {
    if (!tok.frameEntries || !tok.frameEntries.length) continue;
    const args = [];
    for (const fe of tok.frameEntries) {
      const tRefs = Array.isArray(fe.targetRefs) && fe.targetRefs.length
        ? fe.targetRefs
        : (fe.targetRef ? [fe.targetRef] : []);

      const targets = tRefs.map((r) => {
        if (isUnspecifiedSentinelRef(r)) {
          return {
            refKey: '',
            badgeTag: '',
            isUnspecified: true,
            color: '#64748b',
            softColor: 'rgba(100, 116, 139, 0.12)',
            borderColor: 'rgba(100, 116, 139, 0.42)',
            displayName: 'Implícito / Não especificado',
            surface: '',
            glossEn: '',
            glossDisplay: '',
            originRefPt: '',
            sameVerse: true
          };
        }

        const ck = canonicalRefKey(r);
        const grp = participantMap.get(ck);
        if (grp) {
          return {
            refKey: grp.refId,
            badgeTag: grp.badgeTag,
            isUnspecified: false,
            color: grp.color,
            softColor: grp.softColor,
            borderColor: grp.borderColor,
            displayName: grp.displayName,
            surface: grp.surface,
            glossEn: grp.glossEn,
            glossDisplay: grp.glossDisplay,
            originRefPt: grp.originRefPt,
            sameVerse: grp.sameVerse
          };
        }
        const info = describeResolvedRef(r, refLookup, currentBcv);
        return {
          refKey: info.canonicalKey,
          badgeTag: '',
          isUnspecified: Boolean(info.isUnspecified),
          color: '#64748b',
          softColor: 'rgba(100, 116, 139, 0.12)',
          borderColor: 'rgba(100, 116, 139, 0.45)',
          displayName: info.displayName,
          surface: info.surface,
          glossEn: info.glossEn,
          glossDisplay: info.glossDisplay,
          originRefPt: info.refPt,
          sameVerse: info.sameVerse
        };
      });

      const primary = targets[0] || null;
      args.push({
        roleKey: fe.roleKey,
        rolePt: fe.rolePt,
        targetRef: isUnspecifiedSentinelRef(fe.targetRef) ? '' : fe.targetRef,
        targetSurface: primary ? primary.surface : '',
        targetGlossEn: primary ? primary.glossEn : '',
        targetGlossDisplay: primary ? primary.glossDisplay : '',
        targets
      });
    }

    frameRelations.push({
      predicateTokenId: tok.id,
      predicateSurface: tok.surface,
      predicateLemma: tok.lemma,
      predicateGlossEn: tok.glossEn,
      predicateGlossDisplay: tok.glossCombined || tok.glossDisplay,
      predicateMorphPt: tok.morphPt,
      arguments: args
    });
  }

  return { participants, frameRelations };
}

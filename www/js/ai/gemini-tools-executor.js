import { store } from '../core/store.js';
import { getBookName, formatReference } from '../core/canon.js';
import {
  CANON_BOOK_GROUPS,
  normalizeWordKey
} from '../formats/analytics-service.js';
import {
  ensureTheographicPeopleLoaded,
  searchPeople,
  getPersonFamilyContext,
  getChapterPeopleMap,
  getPeopleForVerse,
  getPeopleForPlace,
  getAllPeopleGroups,
  getGroupDetailContext
} from '../formats/people-service.js';
import {
  ensureTheographicEventsLoaded,
  getChapterEventsMap,
  getEventsForVerse,
  getChapterChronologyRange,
  getEventsForPlace,
  listEvents,
  getEventDetailContext
} from '../formats/events-service.js';
import {
  ensureBiblePlacesLoaded,
  findPlaceByName,
  getDatasetLocationsForBook
} from '../formats/map-gazetteer.js';
import {
  ensureAerialPhotosLoaded,
  getAerialPlateById,
  getAerialPlatesForPlace,
  getAerialPlatesForChapter,
  getAllAerialPlates,
  getAerialImageSrc
} from '../formats/aerial-photos-service.js';
import {
  getMaculaStatus,
  getMaculaVerseBundle,
  buildMaculaAiGroundingText,
  searchMaculaOccurrences,
  getGreekSynonymsForLemma,
  getSemanticDomainProfile,
  getGrammarProfile,
  getNtConditionalsInScope,
  getSpeakerStatsInScope,
  getEditionDiffsInScope
} from '../formats/macula-service.js';
import { getGeminiConfig } from './gemini-config.js';
import { getGeminiAppBridge } from './gemini-app-bridge.js';
import {
  parseFlexibleReference,
  execBuscarPassagem,
  execConsultarComentarios,
  execConsultarDicionario,
  execConsultarReferenciasCruzadas,
  execAnaliseEstudio,
  execConsultarProfeciasPayne,
  execPesquisarWebAberta
} from './gemini-tools-exegesis.js';
import { execConsultarBibliotecaLocal } from './gemini-tools-library.js';

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getPlaceCoords(p) {
  if (!p) return null;
  const lat = Number(p.lat ?? p.latitude);
  const lng = Number(p.lng ?? p.lon ?? p.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
  return { lat, lng };
}

/**
 * Converte imagem (cache offline IndexedDB ou URL com CORS liberado) em JPEG Base64 reduzido
 * (máx. 1024px) para economizar tokens no Free Tier mantendo excelente nitidez topográfica.
 */
async function loadImageAsCompactBase64(srcUrl, maxDim = 1024) {
  if (!srcUrl || typeof document === 'undefined') return null;
  try {
    const resp = await fetch(srcUrl);
    if (!resp.ok) return null;
    const blob = await resp.blob();
    const objUrl = URL.createObjectURL(blob);

    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = objUrl;
      });

      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const w = Math.max(1, Math.round((img.naturalWidth || 512) * scale));
      const h = Math.max(1, Math.round((img.naturalHeight || 512) * scale));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);

      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      const base64 = dataUrl.split(',')[1] || '';
      return base64 ? { mimeType: 'image/jpeg', data: base64, width: w, height: h } : null;
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  } catch (err) {
    return null;
  }
}

// ==================== 7B. CONSULTAR MACULA (CLEAR-BIBLE 66 LIVROS) ====================

function normalizeStrongQuery(raw) {
  const m = /^([HhGg])\s*0*(\d+)([a-zA-Z]?)$/.exec(String(raw || '').trim());
  if (!m) return '';
  return `${m[1].toUpperCase()}${m[2].padStart(4, '0')}${(m[3] || '').toLowerCase()}`;
}

function resolveMaculaBooksScope(rawRef) {
  const clean = String(rawRef || '').trim();
  if (!clean) return [];

  const norm = normalizeWordKey(clean);
  if (norm === 'all' || norm === 'todos' || norm === 'todaabiblia' || norm === 'biblia') {
    return [];
  }
  if (norm === 'at' || norm === 'ot' || norm === 'antigotestamento') {
    return Array.from({ length: 39 }, (_, i) => i + 1);
  }
  if (norm === 'nt' || norm === 'novotestamento') {
    return Array.from({ length: 27 }, (_, i) => 40 + i);
  }

  const groupHit = CANON_BOOK_GROUPS.find((g) =>
    normalizeWordKey(g.id) === norm ||
    normalizeWordKey(g.label) === norm ||
    normalizeWordKey(g.label).includes(norm)
  );
  if (groupHit && Array.isArray(groupHit.books) && groupHit.books.length) {
    return groupHit.books.slice();
  }

  const parsed = parseFlexibleReference(clean);
  if (parsed && parsed.book >= 1 && parsed.book <= 66) {
    return [parsed.book];
  }

  return [];
}

async function execConsultarMacula(args = {}) {
  const st = await getMaculaStatus();
  if (!st || !st.available) {
    return {
      disponivel: false,
      aviso: 'Banco macula_bible.db ainda não instalado em EstudoBiblico/Bancos/MACULA/. Execute o workflow "Compilar Banco MACULA" na aba Actions do GitHub e copie o arquivo gerado para EstudoBiblico/Download/.'
    };
  }

  const acao = String(args.acao || 'analisar_versiculo');
  const rawRef = String(args.referencia || '').trim();
  const rawTerm = String(args.termo || '').trim();
  const edition = args.edicao && args.edicao !== 'auto'
    ? String(args.edicao).trim().toUpperCase()
    : '';
  const limit = Math.max(1, Math.min(50, Number(args.limite) || 20));
  const curState = store.getState();

  // 1. Análise completa de versículo (morfologia, domínios, participantes, falantes, condicionais, árvore)
  if (acao === 'analisar_versiculo') {
    const parsed = rawRef ? parseFlexibleReference(rawRef) : null;
    const book = parsed ? parsed.book : (Number(curState.book) || 1);
    const chapter = parsed ? parsed.chapter : (Number(curState.chapter) || 1);
    const verse = parsed ? (parsed.verse || 1) : (Number(curState.verse) || 1);
    const includeTree = args.incluir_arvore !== false;

    const [bundle, groundingText] = await Promise.all([
      getMaculaVerseBundle(book, chapter, verse, { edition }),
      buildMaculaAiGroundingText(book, chapter, verse, {
        edition,
        includeTree,
        maxTokens: 45
      })
    ]);

    if (!bundle || !bundle.available || !bundle.tokens.length) {
      return {
        referencia: formatReference(book, chapter, verse),
        aviso: 'Nenhum token MACULA encontrado para este versículo na edição solicitada.'
      };
    }

    return {
      fonte: `Clear-Bible MACULA (${bundle.edition})`,
      referencia: bundle.refPt,
      testamento: bundle.testament,
      texto_original: bundle.originalText,
      total_tokens: bundle.tokens.length,
      falantes: bundle.speakers.map((s) => ({
        nivel: s.nestingLevel,
        falante: s.speakerLabelPt,
        tipo: s.speakerKindLabelPt,
        entrega: s.deliveryType || ''
      })),
      condicionais_nt: bundle.conditionals.map((c) => ({
        classe: c.classLabelPt,
        dica_traducao: c.translationHintPt,
        protase: c.protasisText,
        apodose: c.apodosisText,
        notas: c.notes || ''
      })),
      nao_condicionais_nt: bundle.nonConditionals.map((nc) => ({
        categoria: nc.category,
        texto_grego: nc.greekText,
        notas: nc.notes || ''
      })),
      variante_sblgnt_n1904: bundle.editionDiff
        ? {
            tipo: bundle.editionDiff.diffKind,
            sblgnt: bundle.editionDiff.sblgntText,
            nestle1904: bundle.editionDiff.n1904Text
          }
        : null,
      participantes: bundle.participants.slice(0, 12),
      papeis_semanticos: bundle.frameRelations.slice(0, 10),
      grounding_academico: groundingText
    };
  }

  // 2. Busca de ocorrências por código Strong, Louw-Nida, sentido SDBH ou lema original
  if (acao === 'buscar_ocorrencias') {
    if (!rawTerm) {
      return { erro: 'Informe o termo para buscar ocorrências (código Strong, código Louw-Nida, sentido SDBH ou lema original).' };
    }

    const parsedRef = rawRef ? parseFlexibleReference(rawRef) : null;
    const filterBook = parsedRef && parsedRef.book ? parsedRef.book : 0;
    const normStrong = normalizeStrongQuery(rawTerm);
    const isLnCode = /^\d{1,2}\.\d+/.test(rawTerm);
    const isNumericSdbh = /^\d{6,}/.test(rawTerm);

    const queryOpts = {
      book: filterBook,
      edition,
      limit
    };

    let modeUsed = 'lemma';
    if (normStrong) {
      queryOpts.strong = normStrong;
      queryOpts.testament = normStrong.startsWith('H') ? 'OT' : 'NT';
      modeUsed = 'strong';
    } else if (isLnCode) {
      queryOpts.lnCode = rawTerm;
      queryOpts.testament = 'NT';
      modeUsed = 'louw_nida';
    } else if (isNumericSdbh) {
      queryOpts.senseId = rawTerm;
      queryOpts.testament = 'OT';
      modeUsed = 'sdbh_sense';
    } else {
      queryOpts.lemma = rawTerm;
    }

    let items = await searchMaculaOccurrences(queryOpts);
    if (!items.length && modeUsed === 'sdbh_sense') {
      items = await searchMaculaOccurrences({
        domainCode: rawTerm,
        book: filterBook,
        testament: 'OT',
        edition,
        limit
      });
      if (items.length) modeUsed = 'sdbh_domain';
    }

    return {
      termo: rawTerm,
      criterio: modeUsed,
      livro_filtro: filterBook ? getBookName(filterBook) : 'Todos',
      total_retornados: items.length,
      ocorrencias: items.map((it) => ({
        ref: it.refPt,
        forma: it.surface,
        lema: it.lemma,
        strong: it.strong,
        morfologia: it.morphPt,
        glosa_en: it.glossEn,
        dominio: it.domainPt || it.lnCode || it.domainCode || ''
      }))
    };
  }

  // 3. Sinônimos gregos (sources/Clear/synonyms)
  if (acao === 'sinonimos_gregos') {
    if (!rawTerm) {
      return { erro: 'Informe um lema grego (ex.: "ἀγαπάω") ou código Strong do NT (ex.: "G25") para consultar sinônimos.' };
    }
    let targetLemma = rawTerm;
    const normStrong = normalizeStrongQuery(rawTerm);
    if (normStrong && normStrong.startsWith('G')) {
      const sample = await searchMaculaOccurrences({ strong: normStrong, testament: 'NT', limit: 1 });
      if (sample.length && sample[0].lemma) {
        targetLemma = sample[0].lemma;
      }
    }
    const syn = await getGreekSynonymsForLemma(targetLemma);
    return {
      consulta: rawTerm,
      lema_resolvido: syn.lemma || targetLemma,
      grupos: syn.groups,
      membros: syn.members.slice(0, limit)
    };
  }

  // 4. DNA de Domínios Semânticos (SDBH no AT / Louw-Nida no NT)
  if (acao === 'perfil_dominios') {
    let books = resolveMaculaBooksScope(rawRef);
    if (!books.length) {
      books = [Number(curState.book) || 45];
    }
    const items = await getSemanticDomainProfile({ books, limit });
    return {
      escopo: rawRef || getBookName(books[0]),
      total_livros: books.length,
      dominios: items
    };
  }

  // 5. Perfil Gramatical (Binyanim no AT / Indicativo × Imperativo, Tempos e Vozes no NT)
  if (acao === 'perfil_gramatical') {
    const parsed = rawRef ? parseFlexibleReference(rawRef) : null;
    const book = parsed && parsed.book ? parsed.book : (Number(curState.book) || 45);
    const profile = await getGrammarProfile({ book });
    return {
      livro: profile.bookName,
      testamento: profile.testament,
      modos_ou_binyanim: profile.items,
      ...(profile.tenses ? { tempos: profile.tenses } : {}),
      ...(profile.voices ? { vozes: profile.voices } : {}),
      ...(profile.indicativeVsImperative && profile.indicativeVsImperative.length
        ? { indicativo_vs_imperativo_por_capitulo: profile.indicativeVsImperative }
        : {})
    };
  }

  // 6. Orações Condicionais do Novo Testamento Grego
  if (acao === 'condicionais_nt') {
    const books = resolveMaculaBooksScope(rawRef).filter((b) => b >= 40);
    const condClass = String(args.classe_condicional || 'all');
    const items = await getNtConditionalsInScope({ books, condClass, limit });
    return {
      escopo: rawRef || 'Todo o Novo Testamento',
      classe_filtro: condClass,
      total_retornadas: items.length,
      condicionais: items.map((c) => ({
        ref: c.refPt,
        classe: c.classLabelPt,
        dica_traducao: c.translationHintPt,
        protase: c.protasisText,
        apodose: c.apodosisText,
        forca_ilocucionaria: c.illocutionaryForce || '',
        notas: c.notes || ''
      }))
    };
  }

  // 7. Ranking de Falantes & Citações Aninhadas (AT + NT)
  if (acao === 'falantes') {
    const books = resolveMaculaBooksScope(rawRef);
    const items = await getSpeakerStatsInScope({ books, limit });
    return {
      escopo: rawRef || 'Toda a Bíblia (66 livros)',
      total_falantes_listados: items.length,
      falantes: items.map((s) => ({
        falante: s.speakerLabelPt,
        tipo: s.speakerKindLabelPt,
        citacoes: s.quoteCount,
        livros: s.booksCount,
        aninhamento_maximo: s.maxNesting
      }))
    };
  }

  // 8. Crítica Textual: Diferenças SBLGNT × Nestle 1904
  if (acao === 'variantes_nt') {
    const parsed = rawRef ? parseFlexibleReference(rawRef) : null;
    const book = parsed && parsed.book >= 40 ? parsed.book : 0;
    const chapter = parsed && parsed.book >= 40 && !parsed.isWholeBook ? (parsed.chapter || 0) : 0;
    const items = await getEditionDiffsInScope({ book, chapter, limit });
    return {
      escopo: book ? (chapter ? `${getBookName(book)} ${chapter}` : getBookName(book)) : 'Todo o Novo Testamento',
      total_retornadas: items.length,
      variantes: items.map((d) => ({
        ref: d.refPt,
        tipo: d.diffKind,
        sblgnt: d.sblgntText,
        nestle1904: d.n1904Text,
        exclusivo_sblgnt: d.sblgntOnly,
        exclusivo_nestle1904: d.n1904Only
      }))
    };
  }

  return { erro: `Ação MACULA desconhecida: "${acao}".` };
}

// ==================== 8. CONSULTAR PESSOAS (THEOGRAPHIC) ====================

async function execConsultarPessoas(args = {}) {
  const ready = await ensureTheographicPeopleLoaded();
  if (!ready) return { erro: 'Base genealógica Theographic indisponível neste APK.' };

  const acao = String(args.acao || 'buscar_nome');
  const nome = String(args.nome || '').trim();
  const limit = Math.max(3, Math.min(35, Number(args.limite) || 15));

  if (acao === 'pessoas_do_capitulo') {
    const parsed = parseFlexibleReference(args.referencia || nome);
    if (!parsed) return { erro: 'Informe uma referência válida (ex.: "2Sm 15" ou "Jo 11:1").' };
    if (!parsed.isWholeChapter) {
      const list = await getPeopleForVerse(parsed.book, parsed.chapter, parsed.verse);
      return { referencia: parsed.label, total: list.length, pessoas: list.slice(0, limit).map(compactPerson) };
    }
    const map = await getChapterPeopleMap(parsed.book, parsed.chapter);
    const seen = new Map();
    for (const [vNum, list] of map.entries()) {
      for (const p of list) {
        if (!seen.has(p.id)) seen.set(p.id, { ...compactPerson(p), versiculos_no_cap: [vNum] });
        else if (seen.get(p.id).versiculos_no_cap.length < 8) seen.get(p.id).versiculos_no_cap.push(vNum);
      }
    }
    const out = Array.from(seen.values()).sort((a, b) => (b.versiculos_totais || 0) - (a.versiculos_totais || 0));
    return { referencia: parsed.label, total_pessoas: out.length, pessoas: out.slice(0, limit) };
  }

  if (acao === 'pessoas_do_local') {
    if (!nome) return { erro: 'Informe o nome do local.' };
    const res = await getPeopleForPlace(nome, { limit });
    return {
      local: nome,
      nascidos_total: res.totalBorn,
      falecidos_total: res.totalDied,
      nascidos: (res.born || []).slice(0, limit).map(compactPerson),
      falecidos: (res.died || []).slice(0, limit).map(compactPerson)
    };
  }

  if (acao === 'listar_grupo') {
    const groups = getAllPeopleGroups();
    if (!nome) {
      return { total_grupos: groups.length, grupos: groups.slice(0, 30).map((g) => ({ index: g.index, nome: g.name, categoria: g.categoryLabel, membros: g.memberCount })) };
    }
    const norm = normalizeWordKey(nome);
    const hit = groups.find((g) => normalizeWordKey(g.name).includes(norm) || normalizeWordKey(g.originalName).includes(norm));
    if (!hit) return { aviso: `Grupo "${nome}" não encontrado.`, sugestoes: groups.slice(0, 12).map((g) => g.name) };
    const ctx = await getGroupDetailContext(hit.index);
    return {
      grupo: ctx.group.name,
      categoria: ctx.group.categoryLabel,
      descricao: ctx.group.description,
      total_membros: ctx.members.length,
      membros: ctx.members.slice(0, limit).map(compactPerson)
    };
  }

  if (!nome) return { erro: 'Informe o nome da pessoa.' };
  const hits = await searchPeople(nome, Math.max(limit, 10));
  if (!hits.length) return { consulta: nome, encontrados: 0, pessoas: [] };

  if (acao === 'familia') {
    const ctx = await getPersonFamilyContext(hits[0].id);
    if (!ctx) return { consulta: nome, encontrados: 0 };
    return {
      pessoa: {
        ...compactPerson(ctx.person),
        outros_nomes: (ctx.person.alsoCalled || []).map((a) => a.name),
        local_nascimento: ctx.person.birthPlace ? ctx.person.birthPlace.name : null,
        local_morte: ctx.person.deathPlace ? ctx.person.deathPlace.name : null,
        grupos: (ctx.person.groups || []).map((g) => g.name),
        principais_livros: (ctx.person.bookCounts || []).slice(0, 6).map((b) => `${b.bookAbbr} (${b.count})`)
      },
      pais: ctx.fathers.map(compactPerson),
      maes: ctx.mothers.map(compactPerson),
      conjuges: ctx.spouses.map(compactPerson),
      filhos: ctx.children.slice(0, 20).map(compactPerson),
      irmaos: ctx.siblings.slice(0, 15).map(compactPerson),
      homonimos_quantidade: ctx.homonyms.length
    };
  }

  return { consulta: nome, encontrados: hits.length, pessoas: hits.slice(0, limit).map(compactPerson) };
}

function compactPerson(p) {
  return {
    id: p.id,
    nome: p.name,
    ...(p.disambiguation ? { detalhe: p.disambiguation } : {}),
    ...(p.lifespanLabel ? { periodo: p.lifespanLabel } : {}),
    ...(p.ageYears ? { idade: p.ageYears } : {}),
    versiculos_totais: p.verseCount || 0
  };
}

// ==================== 9. CONSULTAR CRONOLOGIA (THEOGRAPHIC) ====================

async function execConsultarCronologia(args = {}) {
  const ready = await ensureTheographicEventsLoaded();
  if (!ready) return { erro: 'Base cronológica Theographic indisponível neste APK.' };

  const acao = String(args.acao || 'por_passagem');
  const limit = Math.max(3, Math.min(25, Number(args.limite) || 15));

  if (acao === 'detalhe_evento' && Number(args.event_id) > 0) {
    const ctx = await getEventDetailContext(Number(args.event_id));
    if (!ctx) return { erro: `Evento #${args.event_id} não encontrado.` };
    return {
      evento: {
        id: ctx.event.id,
        titulo: ctx.event.title,
        ano: ctx.event.yearLabel,
        duracao: ctx.event.duration,
        era: ctx.event.eraLabel,
        referencias: ctx.event.ranges.slice(0, 8).map((r) => r.label),
        participantes: ctx.event.participants.slice(0, 15).map((p) => p.name),
        locais: ctx.event.locations.slice(0, 10).map((l) => l.name)
      },
      predecessores: ctx.predecessors.slice(0, 5).map(compactEvent),
      sucessores: ctx.successors.slice(0, 5).map(compactEvent),
      contemporaneos: ctx.contemporaries.slice(0, 10).map(compactEvent)
    };
  }

  if (acao === 'por_local') {
    const q = String(args.consulta || '').trim();
    if (!q) return { erro: 'Informe o nome do local.' };
    const res = await getEventsForPlace(q, { limit });
    return { local: q, total: res.total, eventos: (res.events || []).slice(0, limit).map(compactEvent) };
  }

  if (acao === 'buscar_eventos') {
    const q = String(args.consulta || '').trim();
    const list = await listEvents({ query: q, limit });
    return { consulta: q, total: list.length, eventos: list.slice(0, limit).map(compactEvent) };
  }

  // por_passagem
  const parsed = parseFlexibleReference(args.referencia || args.consulta);
  if (!parsed) return { erro: 'Informe uma referência bíblica válida (ex.: "2Rs 19").' };

  const rangeInfo = await getChapterChronologyRange(parsed.book, parsed.chapter);
  let evs = [];
  if (!parsed.isWholeChapter) {
    evs = await getEventsForVerse(parsed.book, parsed.chapter, parsed.verse);
  }
  if (!evs.length) {
    const map = await getChapterEventsMap(parsed.book, parsed.chapter);
    const seen = new Map();
    for (const list of map.values()) {
      for (const e of list) if (!seen.has(e.id)) seen.set(e.id, e);
    }
    evs = Array.from(seen.values());
  }

  return {
    referencia: parsed.label,
    faixa_cronologica_capitulo: rangeInfo.label || 'Não datado',
    total_eventos: evs.length,
    eventos: evs.slice(0, limit).map(compactEvent)
  };
}

function compactEvent(e) {
  return {
    id: e.id,
    titulo: e.title,
    ano: e.yearLabel,
    era: e.eraShortLabel || e.eraLabel,
    ref: e.firstRangeLabel || ''
  };
}

// ==================== 10. CONTROLAR MAPA ====================

async function execControlarMapa(args = {}) {
  await ensureBiblePlacesLoaded().catch(() => false);
  const acao = String(args.acao || 'localizar');
  const bridge = getGeminiAppBridge();

  if (acao === 'locais_do_livro') {
    const parsed = parseFlexibleReference(args.livro || args.local);
    if (!parsed) return { erro: `Livro não reconhecido: "${args.livro || ''}".` };
    const locs = getDatasetLocationsForBook(parsed.book, { limit: 40 }) || [];
    return {
      livro: getBookName(parsed.book),
      total_locais: locs.length,
      locais: locs.slice(0, 30).map((l) => {
        const c = getPlaceCoords(l);
        return { nome: l.name, tipo: l.type || l.featureType || '', ...(c ? { lat: Number(c.lat.toFixed(4)), lng: Number(c.lng.toFixed(4)) } : {}) };
      })
    };
  }

  if (acao === 'calcular_distancia') {
    const p1 = findPlaceByName(args.local || '');
    const p2 = findPlaceByName(args.destino || '');
    const c1 = getPlaceCoords(p1);
    const c2 = getPlaceCoords(p2);
    if (!p1 || !c1) return { erro: `Coordenadas não encontradas para "${args.local || ''}".` };
    if (!p2 || !c2) return { erro: `Coordenadas não encontradas para "${args.destino || ''}".` };
    const kmReta = haversineKm(c1.lat, c1.lng, c2.lat, c2.lng);
    const kmTerrestre = kmReta * 1.25;
    const diasPe = kmTerrestre / 30;
    return {
      origem: { nome: p1.name, lat: Number(c1.lat.toFixed(4)), lng: Number(c1.lng.toFixed(4)) },
      destino: { nome: p2.name, lat: Number(c2.lat.toFixed(4)), lng: Number(c2.lng.toFixed(4)) },
      distancia_linha_reta_km: Number(kmReta.toFixed(1)),
      rota_terrestre_estimada_km: Math.round(kmTerrestre),
      caminhada_biblica_30km_dia: Number(diasPe.toFixed(1))
    };
  }

  if (acao === 'abrir_rota') {
    if (typeof bridge.openMaps === 'function') {
      bridge.openMaps(null, null, { initialDrawer: 'routes', initialRouteId: args.rota_id || '' });
      return { ok: true, acao_interface: 'Mapa aberto no painel de rotas bíblicas.', rota_id: args.rota_id || '' };
    }
    return { erro: 'Controle de mapa não registrado.' };
  }

  const place = args.local ? findPlaceByName(args.local) : null;
  if (acao === 'abrir_mapa') {
    if (typeof bridge.openMaps === 'function') {
      bridge.openMaps(null, place || null, {});
      return {
        ok: true,
        acao_interface: place ? `Mapa aberto centralizado em ${place.name}.` : 'Mapa interativo aberto.',
        local: place ? { nome: place.name, coords: getPlaceCoords(place) } : null
      };
    }
    return { erro: 'Controle de mapa não registrado.' };
  }

  if (!place) return { aviso: `Local "${args.local || ''}" não encontrado no gazetteer.` };
  return {
    nome: place.name,
    nome_en: place.originalName || place.nameEn || '',
    tipo: place.type || place.featureType || '',
    coords: getPlaceCoords(place),
    nome_moderno: place.modernName || ''
  };
}

// ==================== 11. ABRIR FOTO AÉREA (MULTIMODAL) ====================

async function execAbrirFotoAerea(args = {}) {
  await ensureAerialPhotosLoaded();
  const q = String(args.consulta || '').trim();
  if (!q) return { erro: 'Informe o nome do local, número da prancha ou capítulo.' };

  let plates = [];
  const byId = getAerialPlateById(q);
  if (byId) {
    plates = [byId];
  } else {
    plates = getAerialPlatesForPlace(q, { limit: 6 });
    if (!plates.length) {
      const parsed = parseFlexibleReference(q);
      if (parsed) plates = getAerialPlatesForChapter(parsed.book, parsed.chapter, { limit: 6 });
    }
    if (!plates.length) {
      plates = getAllAerialPlates({ query: q }).slice(0, 6);
    }
  }

  if (!plates.length) {
    return { consulta: q, encontradas: 0, aviso: `Nenhuma prancha aérea de 1925 encontrada para "${q}".` };
  }

  const mainPlate = plates[0];
  const bridge = getGeminiAppBridge();
  if (args.abrir_na_tela && typeof bridge.openPhotos === 'function') {
    bridge.openPhotos({ initialPlateId: mainPlate.id, initialTab: 'aerial' });
  }

  let inlineParts = [];
  let imageAttached = false;

  if (args.enviar_para_analise) {
    const imgInfo = await getAerialImageSrc(mainPlate, 'restored');
    if (imgInfo && imgInfo.src) {
      const compact = await loadImageAsCompactBase64(imgInfo.src, 1024);
      if (compact && compact.data) {
        inlineParts = [{ inlineData: { mimeType: compact.mimeType, data: compact.data } }];
        imageAttached = true;
      }
    }
  }

  return {
    __inlineParts: inlineParts,
    fonte: 'Coleção Aérea Histórica Gustaf Dalman (1925)',
    imagem_anexada_para_analise: imageAttached,
    aberto_na_tela: Boolean(args.abrir_na_tela),
    prancha_principal: {
      id: mainPlate.id,
      numero: mainPlate.plate,
      titulo_pt: mainPlate.titlePt,
      titulo_en: mainPlate.titleEn,
      regiao: mainPlate.region || '',
      data_voo: (mainPlate.flightMeta && mainPlate.flightMeta.date) || '',
      locais: Array.isArray(mainPlate.places) ? mainPlate.places : [],
      referencias: Array.isArray(mainPlate.refs) ? mainPlate.refs.map((r) => r.label).filter(Boolean) : [],
      descricao: mainPlate.description || '',
      areas_marcadas: Array.isArray(mainPlate.regions) ? mainPlate.regions.slice(0, 15).map((r) => r.label || r.gridRef || r.id) : []
    },
    outras_pranchas: plates.slice(1).map((p) => ({ id: p.id, numero: p.plate, titulo: p.titlePt }))
  };
}

// ==================== 12. CONTROLAR INTERFACE DO APP ====================

async function execControlarInterface(args = {}) {
  const bridge = getGeminiAppBridge();
  const acao = String(args.acao || '');
  const parsed = args.referencia ? parseFlexibleReference(args.referencia) : null;

  if (acao === 'ir_para_versiculo') {
    if (!parsed) return { erro: 'Informe uma referência bíblica válida para navegar.' };
    if (typeof bridge.navigateToBible !== 'function') return { erro: 'Navegação não disponível.' };
    let preferredPath = '';
    if (args.versao_biblia) {
      const qn = normalizeWordKey(args.versao_biblia);
      const hit = store.getBibles().find((b) => normalizeWordKey(b.abbr) === qn || normalizeWordKey(b.title).includes(qn));
      if (hit) preferredPath = hit.path;
    }
    await bridge.navigateToBible({ book: parsed.book, chapter: parsed.chapter, verse: parsed.verse, preferredModulePath: preferredPath });
    return { ok: true, acao_interface: `Leitor navegado para ${parsed.label}.` };
  }

  if (acao === 'abrir_estudio_visual') {
    if (typeof bridge.openVisualStudio !== 'function') return { erro: 'Estúdio Visual não disponível.' };
    bridge.openVisualStudio({
      initialTab: args.aba_estudio || 'words',
      initialScopeType: parsed && !parsed.isWholeChapter ? 'chapter' : 'book',
      initialBook: parsed ? parsed.book : 0,
      initialChapter: parsed ? parsed.chapter : 0
    });
    return { ok: true, acao_interface: `Estúdio Visual aberto na aba "${args.aba_estudio || 'words'}".` };
  }

  if (acao === 'abrir_painel_macula') {
    if (typeof bridge.openMaculaPanel !== 'function') return { erro: 'Painel linguístico MACULA não disponível.' };
    const st = store.getState();
    const targetBook = parsed ? parsed.book : (Number(st.book) || 1);
    const targetChapter = parsed ? parsed.chapter : (Number(st.chapter) || 1);
    const targetVerse = parsed ? (parsed.verse || 1) : (Number(st.verse) || 1);
    bridge.openMaculaPanel({
      book: targetBook,
      chapter: targetChapter,
      verse: targetVerse,
      initialTab: 'interlinear'
    });
    return {
      ok: true,
      acao_interface: `Painel linguístico MACULA aberto em ${formatReference(targetBook, targetChapter, targetVerse)}.`
    };
  }

  if (acao === 'abrir_dicionario') {
    if (!args.termo_ou_nome) return { erro: 'Informe o termo para abrir no dicionário.' };
    if (typeof bridge.openDictionaryTerm !== 'function') return { erro: 'Dicionário não disponível.' };
    const isStrong = /^[GH]\s*0*\d+$/i.test(String(args.termo_ou_nome).trim());
    await bridge.openDictionaryTerm(args.termo_ou_nome, { moduleHint: isStrong ? 'strong' : '' });
    return { ok: true, acao_interface: `Dicionário aberto em "${args.termo_ou_nome}".` };
  }

  if (acao === 'abrir_comentario') {
    if (typeof bridge.openCommentary !== 'function') return { erro: 'Visualizador de comentários não disponível.' };
    const st = store.getState();
    await bridge.openCommentary({
      book: parsed ? parsed.book : st.book,
      chapter: parsed ? parsed.chapter : st.chapter,
      verse: parsed ? parsed.verse : st.verse
    });
    return { ok: true, acao_interface: `Comentário aberto em ${parsed ? parsed.label : formatReference(st.book, st.chapter, st.verse)}.` };
  }

  if (acao === 'abrir_arvore_pessoa') {
    if (typeof bridge.openPeople !== 'function') return { erro: 'Árvore genealógica não disponível.' };
    await ensureTheographicPeopleLoaded();
    const hits = args.termo_ou_nome ? await searchPeople(args.termo_ou_nome, 5) : [];
    const personId = hits[0] ? hits[0].id : 0;
    bridge.openPeople({ initialPersonId: personId, initialMode: 'family' });
    return { ok: true, acao_interface: personId ? `Árvore genealógica aberta em ${hits[0].name}.` : 'Árvore genealógica aberta.' };
  }

  if (acao === 'abrir_linha_tempo') {
    if (typeof bridge.openEvents !== 'function') return { erro: 'Linha do tempo não disponível.' };
    bridge.openEvents({ initialMode: 'timeline' });
    return { ok: true, acao_interface: 'Linha do tempo bíblica aberta.' };
  }

  if (acao === 'abrir_referencias_cruzadas') {
    if (typeof bridge.openXrefs !== 'function') return { erro: 'Modal de referências cruzadas não disponível.' };
    const st = store.getState();
    bridge.openXrefs({
      book: parsed ? parsed.book : st.book,
      chapter: parsed ? parsed.chapter : st.chapter,
      verse: parsed ? parsed.verse : st.verse
    });
    return { ok: true, acao_interface: 'Referências cruzadas abertas na tela.' };
  }

  return { erro: `Ação de interface desconhecida: "${acao}".` };
}

// ==================== 13. RENDERIZAR VISUAL (UI GENERATIVA) ====================

function execRenderizarVisual(args = {}, { onVisualWidget = null } = {}) {
  const tipo = String(args.tipo || 'tabela');
  const titulo = String(args.titulo || 'Visualização');
  let parsedData = null;

  try {
    parsedData = typeof args.dados_json === 'string'
      ? JSON.parse(args.dados_json)
      : args.dados_json;
  } catch (err) {
    return { erro: 'dados_json inválido: envie uma string JSON estritamente bem formada.' };
  }

  const widget = {
    id: `vis_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    tipo,
    titulo,
    dados: parsedData
  };

  if (typeof onVisualWidget === 'function') {
    onVisualWidget(widget);
  }

  return { ok: true, renderizado: true, tipo, titulo };
}

// ==================== DESPACHANTE CENTRAL ====================

function enforceOutputBudget(payload, maxChars) {
  const str = JSON.stringify(payload);
  if (str.length <= maxChars) return payload;
  return {
    aviso_truncamento: `Saída reduzida para respeitar limite de ${maxChars} caracteres no Free Tier.`,
    resumo_json: str.slice(0, maxChars - 160)
  };
}

export async function executeGeminiToolCall(toolCall, context = {}) {
  const name = String((toolCall && toolCall.name) || '');
  const args = (toolCall && toolCall.args && typeof toolCall.args === 'object') ? toolCall.args : {};
  const cfg = getGeminiConfig();
  const maxChars = cfg.maxToolOutputChars || 14000;

  let rawResult;
  try {
    switch (name) {
      case 'buscar_passagem':
        rawResult = await execBuscarPassagem(args);
        break;
      case 'consultar_macula':
        rawResult = await execConsultarMacula(args);
        break;
      case 'consultar_comentarios':
        rawResult = await execConsultarComentarios(args, context);
        break;
      case 'consultar_dicionario':
        rawResult = await execConsultarDicionario(args, context);
        break;
      case 'consultar_pessoas':
        rawResult = await execConsultarPessoas(args);
        break;
      case 'consultar_cronologia':
        rawResult = await execConsultarCronologia(args);
        break;
      case 'consultar_referencias_cruzadas':
        rawResult = await execConsultarReferenciasCruzadas(args);
        break;
      case 'executar_analise_estudio':
        rawResult = await execAnaliseEstudio(args, context);
        break;
      case 'consultar_profecias_payne':
        rawResult = await execConsultarProfeciasPayne(args);
        break;
      case 'controlar_mapa':
        rawResult = await execControlarMapa(args);
        break;
      case 'abrir_foto_aerea':
        rawResult = await execAbrirFotoAerea(args);
        break;
      case 'controlar_interface_app':
        rawResult = await execControlarInterface(args);
        break;
      case 'renderizar_visual':
        rawResult = execRenderizarVisual(args, context);
        break;
      case 'consultar_biblioteca_local':
        rawResult = await execConsultarBibliotecaLocal(args);
        break;
      case 'pesquisar_web_aberta':
        rawResult = await execPesquisarWebAberta(args, context);
        break;
      default:
        rawResult = { erro: `Ferramenta não implementada: "${name}".` };
    }
  } catch (err) {
    rawResult = { erro: err && err.message ? err.message : `Falha ao executar ${name}.` };
  }

  let inlineParts = [];
  if (rawResult && typeof rawResult === 'object' && Array.isArray(rawResult.__inlineParts)) {
    inlineParts = rawResult.__inlineParts;
    const clone = { ...rawResult };
    delete clone.__inlineParts;
    rawResult = clone;
  }

  const safePayload = enforceOutputBudget(rawResult || { ok: true }, maxChars);

  // Monta o part no formato oficial Gemini FunctionResponse (preservando id e inlineParts multimodais)
  const functionResponse = {
    name,
    response: safePayload
  };
  if (toolCall && toolCall.id) {
    functionResponse.id = toolCall.id;
  }
  if (inlineParts.length > 0) {
    functionResponse.parts = inlineParts;
  }

  return {
    name,
    args,
    summaryPayload: safePayload,
    part: { functionResponse }
  };
}

// FIM gemini-tools-executor.js

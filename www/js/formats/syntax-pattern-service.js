/**
 * Motor de busca por construção sintática (Itens 16 e 17 do plano das
 * 24 ferramentas, 19/12/2026).
 *
 * Consulta somente leitura o banco do Texto Original
 * (`macula_bible.db`, via nativeBridge, mesmo caminho do
 * macula-service.js): ocorrências do verbo/palavra, tokens do
 * versículo para achar complemento (caso/preposição), voz e agente
 * expresso ou oculto. Agrupa pela construção real encontrada.
 *
 * Selos: forma/construção e ocorrências = Fato; agente oculto e
 * nuance = Inferência; agrupamento por campo semântico e a escolha
 * do complemento mais próximo quando há vários candidatos = Modelo
 * (declarado no item). Sem o banco no aparelho, devolve
 * available:false para a tela degradar em pt-BR — nunca inventa.
 */
import { nativeBridge } from '../bridge/native-bridge.js';
import { formatReference, getBookName } from '../core/canon.js';
import { getMaculaStatus } from './macula-service.js';
import { initMaculaPtCache } from './macula-pt-cache.js';
import {
  formatGlossByDisplayMode,
  formatTokenMorphPt,
  parseSemanticFramePt,
  translateBinyanPt,
  translateCaseOrStatePt,
  translatePosPt,
  translateVoicePt
} from './macula-pt-labels.js';

const TOKEN_COLUMNS = `id, testament, edition, book, chapter, verse, pos_idx,
  surface, normalized, lemma, translit, strong, pos, morph, stem_or_tense,
  voice, mood, gram_case, person, number, gender, gloss_en, sense_id,
  sense_num, ln_code, domain_code, core_domain, contextual_domain,
  semantic_frame, subj_ref, participant_ref`;

const MAX_OCCURRENCES = 2000;

// Termo comum em português → glosa em inglês da base (a glosa do
// banco é em inglês; o mapa é só ponte de busca, declarado na tela).
const PT_TO_GLOSS = Object.freeze({
  perdoar: 'forgive', crer: 'believe', acreditar: 'believe', amar: 'love',
  enviar: 'send', dizer: 'say', fazer: 'do', dar: 'give', vir: 'come',
  ir: 'go', ver: 'see', ouvir: 'hear', falar: 'speak', conhecer: 'know',
  salvar: 'save', curar: 'heal', ensinar: 'teach', seguir: 'follow',
  buscar: 'seek', pedir: 'ask', receber: 'receive', viver: 'live',
  morrer: 'die', pecar: 'sin', arrepender: 'repent', batizar: 'baptize',
  orar: 'pray', louvar: 'praise', adorar: 'worship', servir: 'serve',
  obedecer: 'obey', julgar: 'judge', condenar: 'condemn',
  justificar: 'justify', revelar: 'reveal', escrever: 'write',
  ler: 'read', comer: 'eat', beber: 'drink', andar: 'walk',
  permanecer: 'abide', confiar: 'trust', esperar: 'hope', temer: 'fear',
  sofrer: 'suffer', vencer: 'overcome', construir: 'build',
  destruir: 'destroy', criar: 'create', abencoar: 'bless',
  oferecer: 'offer', sacrificar: 'sacrifice', chamar: 'call',
  escolher: 'choose', guardar: 'keep', lembrar: 'remember',
  esquecer: 'forget', chorar: 'weep', alegrar: 'rejoice',
  pecado: 'sin', fe: 'faith', amor: 'love', graca: 'grace',
  deus: 'god', cristo: 'christ', espirito: 'spirit', palavra: 'word',
  vida: 'life', morte: 'death', lei: 'law', coracao: 'heart',
  mundo: 'world', ceu: 'heaven', terra: 'earth', povo: 'people',
  rei: 'king', profeta: 'prophet', templo: 'temple', sangue: 'blood',
  corpo: 'body', alma: 'soul', verdade: 'truth', luz: 'light',
  trevas: 'darkness', justica: 'righteousness', misericordia: 'mercy',
  alianca: 'covenant', promessa: 'promise', reino: 'kingdom',
  evangelho: 'gospel', igreja: 'church', discipulo: 'disciple',
  apostolo: 'apostle', irmao: 'brother', pai: 'father', filho: 'son',
  mae: 'mother', mulher: 'woman', homem: 'man', crianca: 'child',
  agua: 'water', pao: 'bread', vinho: 'wine', azeite: 'oil',
  fogo: 'fire', vento: 'wind', mar: 'sea', monte: 'mountain',
  cidade: 'city', casa: 'house', caminho: 'way', porta: 'door',
  mao: 'hand', olho: 'eye', boca: 'mouth', nome: 'name',
  gloria: 'glory', honra: 'honor', poder: 'power', sabedoria: 'wisdom',
  conhecimento: 'knowledge', medo: 'fear', alegria: 'joy', paz: 'peace',
  ira: 'wrath', juizo: 'judgment', salvacao: 'salvation',
  redencao: 'redemption', ressurreicao: 'resurrection', cruz: 'cross',
  cordeiro: 'lamb', pastor: 'shepherd', ovelha: 'sheep',
  semente: 'seed', fruto: 'fruit', arvore: 'tree', pedra: 'stone',
  ouro: 'gold', prata: 'silver', dinheiro: 'money', trabalho: 'work',
  descanso: 'rest', sabado: 'sabbath', festa: 'feast',
  sacrificio: 'sacrifice', oferta: 'offering', altar: 'altar',
  sacerdote: 'priest', anjo: 'angel', demonio: 'demon',
  satanas: 'satan', diabo: 'devil', idolo: 'idol', nacao: 'nation',
  gentios: 'gentile', judeu: 'jew', israel: 'israel',
  jerusalem: 'jerusalem'
});

export const SYNTAX_SCOPES = Object.freeze([
  { id: 'nt', label: 'Novo Testamento' },
  { id: 'ot', label: 'Antigo Testamento' },
  { id: 'all', label: 'Toda a Bíblia' },
  { id: 'gospels', label: 'Evangelhos' },
  { id: 'paul', label: 'Cartas de Paulo' },
  { id: 'book', label: 'Um livro' }
]);

export function syntaxScopeBooks(scope, book = 0) {
  const range = (from, to) => Array.from(
    { length: to - from + 1 }, (_, i) => from + i
  );
  switch (String(scope || 'nt')) {
    case 'ot': return range(1, 39);
    case 'all': return range(1, 66);
    case 'gospels': return range(40, 43);
    case 'paul': return range(45, 57);
    case 'book': {
      const b = Number(book) || 0;
      return b >= 1 && b <= 66 ? [b] : range(40, 66);
    }
    case 'nt':
    default: return range(40, 66);
  }
}

function editionsForBooks(books) {
  const editions = [];
  if (books.some((b) => b <= 39)) editions.push('WLC');
  if (books.some((b) => b >= 40)) editions.push('SBLGNT');
  return editions;
}

async function runQuery(sql, params = []) {
  const st = await getMaculaStatus();
  if (!st || !st.available || !st.path) return null;
  const res = await nativeBridge.queryMaculaDb(st.path, sql, params);
  return Array.isArray(res && res.rows) ? res.rows : [];
}

export async function getSyntaxDbStatus() {
  const st = await getMaculaStatus().catch(() => null);
  return {
    available: Boolean(st && st.available),
    expectedPath: String((st && st.expectedPath)
      || 'EstudoBiblico/Bancos/MACULA/macula_bible.db')
  };
}

function stripAccents(text) {
  return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function isStrongCode(text) {
  return /^[GH]\d{1,5}[A-Z]?$/i.test(String(text || '').trim());
}

function hasOriginalScript(text) {
  return /[\u0370-\u03FF\u1F00-\u1FFF\u0590-\u05FF]/.test(String(text || ''));
}

function glossWords(gloss) {
  return stripAccents(gloss).toLowerCase().match(/[a-z]+/g) || [];
}

/**
 * Resolve o termo digitado (lema no original, Strong, transliteração
 * ou palavra em português/inglês pela glosa) para lemas reais da base.
 * Devolve { kind, lemmas: [{lemma, strong, count, gloss}], note }.
 */
async function resolveTerm(term, { books, verbOnly }) {
  const clean = String(term || '').trim();
  if (!clean) return { kind: 'empty', lemmas: [], note: '' };
  const editions = editionsForBooks(books);
  const edPh = editions.map(() => '?').join(',');
  const bookPh = books.map(() => '?').join(',');
  const posClause = verbOnly ? "AND LOWER(pos) IN ('verb', 'v')" : '';

  if (isStrongCode(clean)) {
    const strong = clean.toUpperCase();
    const rows = await runQuery(
      `SELECT lemma, strong, gloss_en, COUNT(*) AS cnt FROM tokens
       WHERE edition IN (${edPh}) AND book IN (${bookPh}) ${posClause}
         AND UPPER(strong) = ?
       GROUP BY lemma, strong ORDER BY cnt DESC LIMIT 8`,
      [...editions, ...books, strong]
    );
    return {
      kind: 'strong',
      lemmas: (rows || []).map((r) => ({
        lemma: String(r.lemma || ''), strong: String(r.strong || strong),
        count: Number(r.cnt) || 0, gloss: glossDisplay(r.gloss_en)
      })),
      note: rows && rows.length ? '' : `Nenhuma ocorrência de ${strong} neste escopo.`
    };
  }

  if (hasOriginalScript(clean)) {
    const rows = await runQuery(
      `SELECT lemma, strong, gloss_en, COUNT(*) AS cnt FROM tokens
       WHERE edition IN (${edPh}) AND book IN (${bookPh}) ${posClause}
         AND lemma = ?
       GROUP BY lemma, strong ORDER BY cnt DESC LIMIT 8`,
      [...editions, ...books, clean]
    );
    return {
      kind: 'lemma',
      lemmas: (rows || []).map((r) => ({
        lemma: String(r.lemma || clean), strong: String(r.strong || ''),
        count: Number(r.cnt) || 0, gloss: glossDisplay(r.gloss_en)
      })),
      note: rows && rows.length ? '' : `O lema “${clean}” não aparece neste escopo.`
    };
  }

  // Português comum → glosa em inglês; senão tenta a própria palavra
  // como glosa/transliteração.
  const key = stripAccents(clean).toLowerCase().replace(/[^a-z ]/g, '').trim();
  const glossTerm = PT_TO_GLOSS[key] || key.split(/\s+/)[0] || '';
  const rows = glossTerm ? await runQuery(
    `SELECT lemma, strong, gloss_en, translit, COUNT(*) AS cnt FROM tokens
     WHERE edition IN (${edPh}) AND book IN (${bookPh}) ${posClause}
       AND (LOWER(gloss_en) LIKE ? OR LOWER(translit) = ?)
     GROUP BY lemma, strong, gloss_en ORDER BY cnt DESC LIMIT 60`,
    [...editions, ...books, `%${glossTerm}%`, key]
  ) : [];
  const byLemma = new Map();
  for (const r of rows || []) {
    const lemma = String(r.lemma || '');
    if (!lemma) continue;
    const glossHit = glossWords(r.gloss_en).includes(glossTerm);
    const translitHit = stripAccents(r.translit).toLowerCase() === key;
    if (!glossHit && !translitHit) continue;
    const prev = byLemma.get(lemma);
    const count = Number(r.cnt) || 0;
    if (!prev || count > prev.count) {
      byLemma.set(lemma, {
        lemma, strong: String(r.strong || ''), count,
        gloss: glossDisplay(r.gloss_en)
      });
    } else {
      prev.count += count;
    }
  }
  const lemmas = [...byLemma.values()]
    .sort((a, b) => b.count - a.count).slice(0, 6);
  return {
    kind: PT_TO_GLOSS[key] ? 'portugues' : 'glosa',
    lemmas,
    note: lemmas.length
      ? `“${clean}” foi ligado pela glosa da base${PT_TO_GLOSS[key] ? ` (“${glossTerm}”)` : ''} a ${lemmas.length} ${Number(lemmas.length)===1?'lema':'lemas'}; confira o lema em cada cartão.`
      : `Não achei lema para “${clean}” neste escopo. Tente o lema no original, o código Strong (ex.: G4100) ou outra palavra.`
  };
}

function glossDisplay(glossEn) {
  const info = formatGlossByDisplayMode(glossEn);
  return info.combined || info.display || String(glossEn || '');
}

function canonicalId(rawId) {
  return String(rawId || '').trim().replace(/^[onON]/, '');
}

function isSentinelRef(rawId) {
  const clean = String(rawId || '').trim();
  return !clean || /^[onON]?0{6,}$/.test(clean);
}

function splitRefs(raw) {
  return String(raw || '').split(/[\s,;|]+/).map((s) => s.trim()).filter(Boolean);
}

function voiceKindOf(row) {
  const voice = String(row.voice || '').toLowerCase().replace(/[^a-z]/g, '');
  if (voice) {
    if (voice.includes('passive') || voice === 'pass') return 'passive';
    if (voice.includes('middle') || voice === 'mid') return 'middle';
    if (voice.includes('active') || voice === 'act') return 'active';
    if (voice.includes('deponent')) return 'middle';
  }
  // AT: a voz mora no binyan (tronco verbal).
  const stem = String(row.stem_or_tense || '').toLowerCase();
  if (/niphal|nifal|pual|hophal|hufal|passive/.test(stem)) return 'passive';
  if (/hithpael|hitpael|reflexive/.test(stem)) return 'middle';
  if (stem) return 'active';
  return '';
}

function voiceLabelPt(row, kind) {
  if (row.voice) return translateVoicePt(row.voice) || kind;
  const meta = translateBinyanPt(row.stem_or_tense);
  if (meta && meta.label) return meta.label;
  return { active: 'Ativa', middle: 'Média', passive: 'Passiva' }[kind] || '';
}

function caseKindOf(row) {
  const raw = String(row.gram_case || '').toLowerCase();
  if (/acc/.test(raw)) return 'accusative';
  if (/dat/.test(raw)) return 'dative';
  if (/gen/.test(raw)) return 'genitive';
  if (/nom/.test(raw)) return 'nominative';
  if (/voc/.test(raw)) return 'vocative';
  return raw ? 'other' : '';
}

function posKindOf(row) {
  const raw = String(row.pos || '').toLowerCase();
  if (raw === 'verb' || raw === 'v') return 'verb';
  if (raw === 'prep' || raw === 'preposition') return 'prep';
  if (raw === 'conj' || raw === 'conjunction') return 'conj';
  if (raw === 'noun' || raw === 'n' || raw === 'subs') return 'noun';
  if (raw === 'pron' || raw === 'pronoun') return 'pronoun';
  if (raw === 'adj' || raw === 'adjective') return 'adjective';
  if (raw === 'det' || raw === 'art' || raw === 'article') return 'article';
  if (raw === 'adv' || raw === 'adverb') return 'adverb';
  if (raw === 'ptcl' || raw === 'particle' || raw === 'prt') return 'particle';
  return raw || 'other';
}

function tokenSummary(row) {
  if (!row) return null;
  return {
    surface: String(row.surface || '').trim() || `(${row.lemma || '—'})`,
    lemma: String(row.lemma || ''),
    translit: String(row.translit || ''),
    strong: String(row.strong || ''),
    posPt: translatePosPt(row.pos),
    morphPt: formatTokenMorphPt(row),
    casePt: translateCaseOrStatePt(row.gram_case),
    gloss: glossDisplay(row.gloss_en),
    lnCode: String(row.ln_code || ''),
    domainCode: String(row.domain_code || '')
  };
}

/**
 * Acha o complemento da ocorrência dentro do versículo:
 * 1) objeto pedido (lema/Strong resolvido), se houver;
 * 2) frase preposicional logo depois da palavra (verbo + prep + caso);
 * 3) finalidade (ἵνα/ὅπως + subjuntivo) depois do verbo;
 * 4) infinitivo logo depois;
 * 5) substantivo/pronome/particípio em acusativo/dativo/genitivo
 *    mais próximo (escolha declarada como Modelo quando há vários).
 */
function findComplement(target, verseTokens, objectLemmas) {
  const idx = verseTokens.findIndex((t) => t.id === target.id);
  const pos = Number(target.pos_idx) || 0;
  const others = verseTokens.filter((t) => t.id !== target.id);
  const prepBefore = (tok) => {
    const before = verseTokens.filter((t) => {
      const d = (Number(tok.pos_idx) || 0) - (Number(t.pos_idx) || 0);
      return d >= 1 && d <= 2 && posKindOf(t) === 'prep';
    });
    return before.length ? before[before.length - 1] : null;
  };

  if (objectLemmas && objectLemmas.size) {
    const hits = others.filter((t) => objectLemmas.has(String(t.lemma || '')));
    if (!hits.length) return null;
    hits.sort((a, b) => Math.abs((Number(a.pos_idx) || 0) - pos)
      - Math.abs((Number(b.pos_idx) || 0) - pos));
    const object = hits[0];
    return {
      kind: 'object', object, prep: prepBefore(object),
      caseKind: caseKindOf(object), candidates: hits.length
    };
  }

  // Frase preposicional colada depois da palavra (ex.: πιστεύω εἰς + acus.).
  const after = others
    .filter((t) => (Number(t.pos_idx) || 0) > pos)
    .sort((a, b) => (Number(a.pos_idx) || 0) - (Number(b.pos_idx) || 0));
  const firstPrep = after.find((t) => posKindOf(t) === 'prep'
    && (Number(t.pos_idx) || 0) - pos <= 2);
  if (firstPrep) {
    const governed = after.find((t) => {
      const d = (Number(t.pos_idx) || 0) - (Number(firstPrep.pos_idx) || 0);
      return d >= 1 && d <= 3
        && ['noun', 'pronoun', 'adjective', 'verb'].includes(posKindOf(t))
        && caseKindOf(t);
    });
    if (governed) {
      return {
        kind: 'prepositional', object: governed, prep: firstPrep,
        caseKind: caseKindOf(governed), candidates: 1
      };
    }
  }

  // Finalidade: ἵνα/ὅπως (ou לְמַעַן no AT) depois do verbo.
  const purpose = after.find((t) => {
    const lemma = String(t.lemma || '');
    return (lemma === 'ἵνα' || lemma === 'ὅπως' || lemma === 'לְמַעַן'
      || lemma === 'למען')
      && (Number(t.pos_idx) || 0) - pos <= 8;
  });
  if (purpose && posKindOf(target) === 'verb') {
    const subj = after.find((t) => (Number(t.pos_idx) || 0) > (Number(purpose.pos_idx) || 0)
      && posKindOf(t) === 'verb');
    return {
      kind: 'purpose', object: subj || purpose, prep: purpose,
      caseKind: '', candidates: 1
    };
  }

  // Infinitivo colado depois (verbo + infinitivo).
  const infinitive = after.find((t) => posKindOf(t) === 'verb'
    && /inf/.test(String(t.mood || '').toLowerCase())
    && (Number(t.pos_idx) || 0) - pos <= 3);
  if (infinitive && posKindOf(target) === 'verb') {
    return {
      kind: 'infinitive', object: infinitive, prep: null,
      caseKind: '', candidates: 1
    };
  }

  const candidates = others.filter((t) => {
    const dist = Math.abs((Number(t.pos_idx) || 0) - pos);
    if (dist > 8) return false;
    const ck = caseKindOf(t);
    if (!['accusative', 'dative', 'genitive'].includes(ck)) return false;
    const pk = posKindOf(t);
    if (['noun', 'pronoun', 'adjective'].includes(pk)) return true;
    // Particípio substantivado em caso oblíquo (ex.: τῷ πέμψαντί).
    return pk === 'verb' && /part/.test(String(t.mood || '').toLowerCase());
  });
  if (!candidates.length) {
    return { kind: 'none', object: null, prep: null, caseKind: '', candidates: 0 };
  }
  const caseRank = { accusative: 0, dative: 1, genitive: 2 };
  candidates.sort((a, b) => {
    const da = Math.abs((Number(a.pos_idx) || 0) - pos);
    const db = Math.abs((Number(b.pos_idx) || 0) - pos);
    if (da !== db) return da - db;
    return (caseRank[caseKindOf(a)] ?? 3) - (caseRank[caseKindOf(b)] ?? 3);
  });
  const object = candidates[0];
  return {
    kind: 'case', object, prep: prepBefore(object),
    caseKind: caseKindOf(object), candidates: candidates.length
  };
}

function agentInfo(target, verseTokens, voiceKind) {
  const byCanonical = new Map(verseTokens.map((t) => [canonicalId(t.id), t]));
  const resolve = (rawId) => {
    if (isSentinelRef(rawId)) return null;
    return byCanonical.get(canonicalId(rawId)) || null;
  };

  // Agente da passiva com ὑπό + genitivo no versículo.
  if (voiceKind === 'passive') {
    const hypoIdx = verseTokens.findIndex((t) => String(t.lemma || '') === 'ὑπό'
      || String(t.lemma || '') === 'ὑπὸ');
    if (hypoIdx >= 0) {
      const agentTok = verseTokens.slice(hypoIdx + 1, hypoIdx + 4)
        .find((t) => caseKindOf(t) === 'genitive');
      if (agentTok) {
        return {
          expressed: true,
          label: `agente expresso: ὑπό + ${agentTok.surface} (genitivo)`
        };
      }
    }
  }

  const frame = parseSemanticFramePt(target.semantic_frame);
  const agentEntry = frame.find((e) => ['a0', 'agent'].includes(
    String(e.roleKey || '').toLowerCase()
  ));
  if (agentEntry) {
    const refs = (agentEntry.targetRefs || []).filter((r) => !isSentinelRef(r));
    if (refs.length) {
      const tok = resolve(refs[0]);
      return {
        expressed: true,
        label: tok
          ? `agente expresso: ${tok.surface}${tok.gloss_en ? ` (“${glossDisplay(tok.gloss_en)}”)` : ''}`
          : 'agente expresso (participante ligado na análise)'
      };
    }
    return { expressed: false, label: 'agente oculto (não especificado na análise)' };
  }

  const subjRefs = [...splitRefs(target.subj_ref), ...splitRefs(target.participant_ref)]
    .filter((r) => !isSentinelRef(r));
  if (subjRefs.length) {
    const tok = resolve(subjRefs[0]);
    if (tok && tok.id !== target.id) {
      return {
        expressed: true,
        label: `${voiceKind === 'passive' ? 'sujeito paciente' : 'sujeito'} expresso: ${tok.surface}`
      };
    }
    return { expressed: true, label: 'participante expresso ligado na análise' };
  }

  if (voiceKind === 'passive') {
    return { expressed: false, label: 'agente oculto (passiva sem agente expresso)' };
  }
  return {
    expressed: false,
    label: 'sujeito não expresso em palavra separada (está na desinência/contexto)'
  };
}

function participantsLabel(target, verseTokens) {
  const byCanonical = new Map(verseTokens.map((t) => [canonicalId(t.id), t]));
  const frame = parseSemanticFramePt(target.semantic_frame);
  const parts = [];
  for (const entry of frame) {
    const refs = (entry.targetRefs || []).filter((r) => !isSentinelRef(r));
    const names = refs.map((r) => {
      const tok = byCanonical.get(canonicalId(r));
      return tok ? tok.surface : '';
    }).filter(Boolean);
    if (names.length) parts.push(`${entry.rolePt}: ${names.join(', ')}`);
  }
  return parts.join(' · ');
}

function constructionLabel(target, complement, voiceKind, voicePt, agent) {
  const lemma = String(target.lemma || target.surface || '—');
  const voicePart = voicePt ? `, ${voicePt.toLowerCase()}` : '';
  const agentPart = voiceKind === 'passive' && !agent.expressed
    ? ', agente oculto' : '';
  if (!complement || complement.kind === 'none' || !complement.object) {
    return `${lemma} sem complemento expresso no versículo (${(voicePt || 'forma registrada').toLowerCase()}${agentPart})`;
  }
  if (complement.kind === 'purpose') {
    return `${lemma} + finalidade (${complement.prep ? complement.prep.lemma : 'ἵνα'} + subjuntivo${voicePart})`;
  }
  if (complement.kind === 'infinitive') {
    return `${lemma} + infinitivo (${complement.object.lemma}${voicePart})`;
  }
  const casePt = translateCaseOrStatePt(complement.object.gram_case)
    || complement.caseKind || 'caso não marcado';
  if (complement.prep) {
    return `${lemma} + ${complement.prep.lemma} + ${casePt.toLowerCase()}${voicePart ? ` (${voicePt.toLowerCase()}${agentPart})` : ''}`;
  }
  const roleHint = voiceKind === 'passive' && complement.caseKind === 'nominative'
    ? ' (sujeito paciente)' : '';
  return `${lemma} + ${casePt.toLowerCase()}${roleHint}${voicePart ? ` (${voicePt.toLowerCase()}${agentPart})` : ''}`;
}

/**
 * Busca por construção.
 * filters: { verbText, objectText, voice, agent, objectCase, scope,
 *            book, targetPos: 'verb'|'any', limit }
 * voice: any|active|middle|passive|passive-no-agent
 * agent: any|expressed|hidden
 * objectCase: any|accusative|dative|genitive|nominative|prepositional
 */
export async function searchSyntaxPattern(filters = {}) {
  await initMaculaPtCache().catch(() => {});
  const status = await getSyntaxDbStatus();
  const scope = String(filters.scope || 'nt');
  const books = syntaxScopeBooks(scope, filters.book);
  const base = {
    available: status.available,
    expectedPath: status.expectedPath,
    scope,
    books,
    total: 0,
    totalOccurrences: 0,
    truncated: false,
    resolvedVerb: [],
    resolvedObject: [],
    notes: [],
    groups: []
  };
  if (!status.available) return base;

  const verbText = String(filters.verbText || '').trim();
  const objectText = String(filters.objectText || '').trim();
  const targetPos = filters.targetPos === 'any' ? 'any' : 'verb';
  if (!verbText) {
    return { ...base, notes: ['Informe a ação/verbo (lema, Strong ou palavra em português).'] };
  }

  const verbResolved = await resolveTerm(verbText, {
    books, verbOnly: targetPos === 'verb'
  });
  base.resolvedVerb = verbResolved.lemmas;
  if (verbResolved.note) base.notes.push(verbResolved.note);
  if (!verbResolved.lemmas.length) return base;

  let objectLemmas = null;
  if (objectText) {
    const objectResolved = await resolveTerm(objectText, {
      books, verbOnly: false
    });
    base.resolvedObject = objectResolved.lemmas;
    if (objectResolved.note) base.notes.push(objectResolved.note);
    if (!objectResolved.lemmas.length) return base;
    objectLemmas = new Set(objectResolved.lemmas.map((l) => l.lemma));
  }

  const editions = editionsForBooks(books);
  const edPh = editions.map(() => '?').join(',');
  const bookPh = books.map(() => '?').join(',');
  const lemmas = verbResolved.lemmas.map((l) => l.lemma);
  const lemmaPh = lemmas.map(() => '?').join(',');
  const posClause = targetPos === 'verb' ? "AND LOWER(pos) IN ('verb', 'v')" : '';
  const limit = Math.max(50, Math.min(MAX_OCCURRENCES, Number(filters.limit) || MAX_OCCURRENCES));

  const countRows = await runQuery(
    `SELECT COUNT(*) AS cnt FROM tokens
     WHERE edition IN (${edPh}) AND book IN (${bookPh}) ${posClause}
       AND lemma IN (${lemmaPh})`,
    [...editions, ...books, ...lemmas]
  );
  base.totalOccurrences = Number(countRows && countRows[0] && countRows[0].cnt) || 0;
  base.truncated = base.totalOccurrences > limit;

  const occurrences = await runQuery(
    `SELECT ${TOKEN_COLUMNS} FROM tokens
     WHERE edition IN (${edPh}) AND book IN (${bookPh}) ${posClause}
       AND lemma IN (${lemmaPh})
     ORDER BY book ASC, chapter ASC, verse ASC, pos_idx ASC
     LIMIT ?`,
    [...editions, ...books, ...lemmas, limit]
  ) || [];

  // Tokens dos capítulos envolvidos (uma consulta por capítulo,
  // em lotes) para achar complemento/agente dentro do versículo.
  const chapterKeys = new Map();
  for (const occ of occurrences) {
    const key = `${occ.edition}|${occ.book}|${occ.chapter}`;
    if (!chapterKeys.has(key)) {
      chapterKeys.set(key, {
        edition: occ.edition, book: Number(occ.book), chapter: Number(occ.chapter)
      });
    }
  }
  const verseTokensByKey = new Map();
  const chapterList = [...chapterKeys.values()];
  for (let i = 0; i < chapterList.length; i += 6) {
    const batch = chapterList.slice(i, i + 6);
    const results = await Promise.all(batch.map((ch) => runQuery(
      `SELECT ${TOKEN_COLUMNS} FROM tokens
       WHERE edition = ? AND book = ? AND chapter = ?
       ORDER BY verse ASC, pos_idx ASC`,
      [ch.edition, ch.book, ch.chapter]
    ).catch(() => [])));
    results.forEach((rows) => {
      for (const row of rows || []) {
        const key = `${row.edition}|${row.book}|${row.chapter}|${row.verse}`;
        if (!verseTokensByKey.has(key)) verseTokensByKey.set(key, []);
        verseTokensByKey.get(key).push(row);
      }
    });
  }

  const voiceFilter = String(filters.voice || 'any');
  const agentFilter = String(filters.agent || 'any');
  const caseFilter = String(filters.objectCase || 'any');
  const items = [];

  for (const occ of occurrences) {
    const verseKey = `${occ.edition}|${occ.book}|${occ.chapter}|${occ.verse}`;
    const verseTokens = verseTokensByKey.get(verseKey) || [occ];
    const complement = findComplement(occ, verseTokens, objectLemmas);
    if (objectLemmas && !complement) continue;

    const voiceKind = voiceKindOf(occ);
    const voicePt = voiceLabelPt(occ, voiceKind);
    const agent = agentInfo(occ, verseTokens, voiceKind);

    if (voiceFilter === 'passive-no-agent') {
      if (voiceKind !== 'passive' || agent.expressed) continue;
    } else if (voiceFilter !== 'any' && voiceKind !== voiceFilter) {
      continue;
    }
    if (agentFilter === 'expressed' && !agent.expressed) continue;
    if (agentFilter === 'hidden' && agent.expressed) continue;
    if (caseFilter === 'prepositional') {
      if (!complement || !complement.prep) continue;
    } else if (caseFilter !== 'any') {
      if (!complement || complement.caseKind !== caseFilter) continue;
    }

    const label = constructionLabel(occ, complement, voiceKind, voicePt, agent);
    items.push({
      book: Number(occ.book), chapter: Number(occ.chapter), verse: Number(occ.verse),
      refPt: formatReference(occ.book, occ.chapter, occ.verse),
      construction: label,
      verb: {
        ...tokenSummary(occ),
        voiceKind, voicePt,
        stemOrTense: String(occ.stem_or_tense || ''),
        mood: String(occ.mood || '')
      },
      object: complement && complement.object ? tokenSummary(complement.object) : null,
      prep: complement && complement.prep ? tokenSummary(complement.prep) : null,
      complementKind: complement ? complement.kind : 'none',
      complementCandidates: complement ? complement.candidates : 0,
      agentExpressed: agent.expressed,
      agentLabel: agent.label,
      participants: participantsLabel(occ, verseTokens),
      originalText: verseTokens
        .filter((t) => String(t.surface || '').trim())
        .map((t) => String(t.surface).trim()).join(' '),
      isRtl: Number(occ.book) <= 39
    });
  }

  const groupsByKey = new Map();
  for (const item of items) {
    const key = item.construction;
    if (!groupsByKey.has(key)) {
      groupsByKey.set(key, {
        key, label: key, count: 0, items: [], byBookMap: new Map(),
        objectsMap: new Map()
      });
    }
    const group = groupsByKey.get(key);
    group.count += 1;
    group.items.push(item);
    group.byBookMap.set(item.book, (group.byBookMap.get(item.book) || 0) + 1);
    if (item.object && item.object.lemma) {
      const prev = group.objectsMap.get(item.object.lemma)
        || { lemma: item.object.lemma, gloss: item.object.gloss, count: 0 };
      prev.count += 1;
      group.objectsMap.set(item.object.lemma, prev);
    }
  }

  base.groups = [...groupsByKey.values()]
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'pt-BR'))
    .map((group) => ({
      key: group.key,
      label: group.label,
      count: group.count,
      items: group.items,
      byBook: [...group.byBookMap.entries()]
        .map(([book, count]) => ({ book, bookName: getBookName(book), count }))
        .sort((a, b) => b.count - a.count || a.book - b.book),
      frequentObjects: [...group.objectsMap.values()]
        .sort((a, b) => b.count - a.count).slice(0, 8)
    }));
  base.total = items.length;
  return base;
}

/**
 * Construções de uma palavra (Item 17): todas as ocorrências do
 * lema/Strong agrupadas pela construção real, com objetos frequentes
 * e distribuição por livro.
 */
export async function getConstructionsForLemma({
  lemma = '', strong = '', scope = 'nt', book = 0
} = {}) {
  const term = String(strong || lemma || '').trim();
  const result = await searchSyntaxPattern({
    verbText: term, objectText: '', voice: 'any', agent: 'any',
    objectCase: 'any', scope, book, targetPos: 'any'
  });
  return { ...result, lemma: String(lemma || ''), strong: String(strong || '') };
}

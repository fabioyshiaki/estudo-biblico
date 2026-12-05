/**
 * Perfilador Híbrido de Módulos (somente leitura SQLite — v3).
 * Inspeciona amostras leves de Bíblias (.bbl.mybible), Comentários (.cmt.mybible) e
 * Dicionários (.dct.mybible e internos) para detectar idioma real do texto, perfil da obra,
 * escopo canônico, idiomas originais embutidos, sistemas de catalogação e os novos recursos
 * embutidos (Transliteração, Lema/Raiz, Glosa, Notas de Rodapé, Referências Cruzadas,
 * Aparato/Variantes, Vogais/Cantilação, Sintaxe/Cláusulas, Títulos/Perícopes, Palavras de
 * Jesus, Multi-versão e Imagens/Tabelas).
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { getAdapterForModule } from './format-registry.js';
import { classifyCompanionDictionary } from './companion-dicts.js';
import { appLogger } from '../core/logger.js';
import {
  inferQuickProfile,
  normalizeLangCode,
  hasScannedProfile,
  hasLatestFeatureScan,
  saveAutoModuleProfile
} from '../core/module-capabilities.js';

const RE_GREEK = /[\u0370-\u03FF\u1F00-\u1FFF]/;
const RE_HEBREW = /[\u0590-\u05FF\uFB1D-\uFB4F]/;
const RE_HEBREW_NIQQUD_CANT = /[\u0591-\u05C7]/;
const RE_SYRIAC = /[\u0700-\u074F]/;

const RE_PT_WORDS = /\b(nao|não|para|com|que|uma|seu|sua|seus|suas|tambem|também|porque|sobre|entre|pelo|pela|como|mais|quando|onde|esta|este|isso|sao|são|definicao|definição|referencia|referência|senhor|deus)\b/gi;
const RE_EN_WORDS = /\b(the|and|with|from|that|this|which|their|there|about|also|only|meaning|definition|cross|reference|derived|lord|god|bible|hebrew|greek|used|occurs)\b/gi;
const RE_ES_WORDS = /\b(para|con|que|una|tambien|también|porque|sobre|entre|como|mas|más|cuando|donde|esta|este|son|definicion|definición|referencia|senor|señor|dios|pueblo|tierra)\b/gi;

// Padrão de capítulos internos / deuterocanônicos embutidos em tabela dictionary (ex.: TOBIAS_1, JUDITE_3)
const RE_INTERNAL_CHAPTER_KEY = /^[A-Z0-9À-ÿ]{2,18}_\d{1,3}$/;

// Marcadores de Bíblias de análise sintática / gramatical (ex.: AT hebraico ASo, OpenText.org)
const RE_GRAMMAR_BHC = /<div\s+class=['"]bhc['"]\s*>|<pfunction\b|<ckind\b|<ptyp\b/i;
const RE_GRAMMAR_OPENTEXT = /<cl\b[^>]*>\s*<div\b[^>]*class=['"][^'"]*\bc\b|(?:<wg\b[^>]*>\s*)?<div\b[^>]*class=['"][^'"]*\b(?:d|p)\b[\s\S]*?<div\b[^>]*class=['"][^'"]*\bw\b/i;

// Marcadores de recursos embutidos em Bíblias, Comentários e Dicionários MySword
const RE_TRANSLIT_MARKUP = /<(?:T|TR|WTN|TRANSLIT)(?:\s+[^>]*)?>[\s\S]*?(?:<\/?(?:T|TR|WTN|TRANSLIT)>)|data-translit=|class=["'][^"']*il-translit/i;
const RE_TRANSLIT_META = /\b(translit|transliterad|fonetic|phonetic)\b|\(tn\)|\(tr\)/i;
const RE_TRANSLIT_DICT_TEXT = /\b(translit(?:era[cç][aã]o|eration)?|pron[uú]ncia|pronunciation|phonetic|fon[eé]tica)\b/i;
const RE_FOOTNOTE_MARKUP = /<RF(?:\s+[^>]*)?>[\s\S]*?(?:<Rf>|<\/RF>)|<FN\b[^>]*>|<BOX>[\s\S]*?<\/?box>|class=["'][^"']*footnote/i;
const RE_XREF_MARKUP = /<RX\b[^>]*>|<CR\b[^>]*>|href=["']#b\d+/i;
const RE_HEADINGS_MARKUP = /<TS\d?(?:\s+[^>]*)?>[\s\S]*?(?:<Ts>|<\/TS\d?>)/i;
const RE_RED_LETTER_MARKUP = /<FR>[\s\S]*?(?:<Fr>|<\/FR>)/i;
const RE_MEDIA_MARKUP = /<img\b|<table\b|<svg\b/i;
const RE_APPARATUS_MARKUP = /<(?:VAR|APP|AV)\b[^>]*>|class=["'][^"']*(?:apparatus|variant)/i;
const RE_MULTIVERSION_BODY = /(?:<b>|<strong>)\s*[A-Z0-9]{2,10}\s*[:\-–]\s*(?:<\/b>|<\/strong>)[\s\S]{10,450}(?:<b>|<strong>)\s*[A-Z0-9]{2,10}\s*[:\-–]\s*(?:<\/b>|<\/strong>)/;

function extractRows(res) {
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.rows)) return res.rows;
  if (res && Array.isArray(res.results)) return res.results;
  return [];
}

function getFieldCI(row, targetLower) {
  if (!row || typeof row !== 'object') return undefined;
  for (const k of Object.keys(row)) {
    if (k.toLowerCase() === targetLower) return row[k];
  }
  return undefined;
}

function stripTagsToPlain(raw) {
  return String(raw || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<W[HGLTM][^>]*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#\d+;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function detectLanguageFromText(sampleText, fallbackLang = '') {
  const plain = stripTagsToPlain(sampleText);
  if (!plain || plain.length < 18) return fallbackLang;

  const grkCount = (plain.match(/[\u0370-\u03FF\u1F00-\u1FFF]/g) || []).length;
  const hebCount = (plain.match(/[\u0590-\u05FF\uFB1D-\uFB4F]/g) || []).length;
  const latCount = (plain.match(/[A-Za-zÀ-ÿ]/g) || []).length;

  if (grkCount > 45 && grkCount > latCount * 1.4) return 'el';
  if (hebCount > 45 && hebCount > latCount * 1.4) return 'he';

  const ptHits = (plain.match(RE_PT_WORDS) || []).length;
  const enHits = (plain.match(RE_EN_WORDS) || []).length;
  const esHits = (plain.match(RE_ES_WORDS) || []).length;

  const ptBonus = (plain.match(/[ãõçÃÕÇ]/g) || []).length * 2;
  const esBonus = (plain.match(/[ñÑ¿¡]/g) || []).length * 3;

  const scores = [
    { id: 'pt', score: ptHits + ptBonus },
    { id: 'en', score: enHits },
    { id: 'es', score: esHits + esBonus }
  ].sort((a, b) => b.score - a.score);

  if (scores[0].score >= 3 && scores[0].score >= scores[1].score + 2) {
    return scores[0].id;
  }
  return fallbackLang || (scores[0].score >= 2 ? scores[0].id : '');
}

async function readDetailsRowSafe(modulePath) {
  try {
    const res = await nativeBridge.queryModule(modulePath, 'SELECT * FROM details LIMIT 1', []);
    const rows = extractRows(res);
    return rows.length ? rows[0] : null;
  } catch (err) {
    return null;
  }
}

async function listTableNamesSafe(modulePath) {
  try {
    const res = await nativeBridge.queryModule(
      modulePath,
      "SELECT name FROM sqlite_master WHERE type='table'",
      []
    );
    return extractRows(res).map((r) => String(getFieldCI(r, 'name') || '').toLowerCase());
  } catch (err) {
    return [];
  }
}

// ============================================================================
// 1. PERFILADOR DE BÍBLIAS (.bbl.mybible)
// ============================================================================

async function sampleBibleRawRows(mod) {
  const path = mod.path;
  let rows = [];
  let minBook = 0;
  let maxBook = 0;

  try {
    const rangeRes = await nativeBridge.queryModule(
      path,
      'SELECT MIN(Book) AS minb, MAX(Book) AS maxb FROM Bible',
      []
    );
    const r0 = extractRows(rangeRes)[0];
    if (r0) {
      minBook = Number(getFieldCI(r0, 'minb')) || 0;
      maxBook = Number(getFieldCI(r0, 'maxb')) || 0;
    }

    const keyRes = await nativeBridge.queryModule(
      path,
      'SELECT Book, Chapter, Verse, Scripture FROM Bible ' +
      'WHERE (Book = 1 AND Chapter = 1 AND Verse IN (1, 2, 3)) ' +
      'OR (Book = 19 AND Chapter = 23 AND Verse IN (1, 2)) ' +
      'OR (Book = 27 AND Chapter = 2 AND Verse = 4) ' +
      'OR (Book = 40 AND Chapter = 5 AND Verse IN (3, 4)) ' +
      'OR (Book = 43 AND Chapter = 1 AND Verse IN (1, 2, 14)) ' +
      'OR (Book = 45 AND Chapter = 1 AND Verse IN (1, 16)) ' +
      'LIMIT 14',
      []
    );
    rows = extractRows(keyRes);

    if (rows.length < 4) {
      const fbRes = await nativeBridge.queryModule(
        path,
        'SELECT Book, Chapter, Verse, Scripture FROM Bible LIMIT 12',
        []
      );
      rows = extractRows(fbRes);
    }
  } catch (err) {
    const adapter = getAdapterForModule(mod);
    if (adapter) {
      const books = await adapter.getAvailableBooks(path).catch(() => []);
      if (books.length) {
        minBook = books[0];
        maxBook = books[books.length - 1];
        const sampleVerses = await adapter
          .getChapterVerses(path, books[0], 1, { showStrongs: true, showMorph: true })
          .catch(() => []);
        rows = (sampleVerses || []).slice(0, 8).map((v) => ({
          Book: v.book,
          Chapter: v.chapter,
          Verse: v.verse,
          Scripture: v.html || v.text || ''
        }));
      }
    }
  }

  return { rows, minBook, maxBook };
}

export async function profileBibleModule(mod) {
  const quick = inferQuickProfile(mod);
  const path = mod && mod.path;
  if (!path) return quick;

  const [details, sampled] = await Promise.all([
    readDetailsRowSafe(path),
    sampleBibleRawRows(mod)
  ]);

  const rows = sampled.rows || [];
  const rawBlob = rows.map((r) => String(getFieldCI(r, 'scripture') || '')).join('\n');
  const metaHay = `${mod.abbr || ''} ${mod.title || ''} ${mod.fileName || ''} ${details ? String(getFieldCI(details, 'title') || '') : ''} ${details ? String(getFieldCI(details, 'description') || '') : ''}`;
  const features = new Set();

  const isGrammarSyntax =
    RE_GRAMMAR_BHC.test(rawBlob) ||
    RE_GRAMMAR_OPENTEXT.test(rawBlob) ||
    /\b(aso|opentext|sintax|synta[xt]|gramat|grammar)\b|\(aso\)/i.test(metaHay);

  const isTotht = /<(?:Hb|Gr|Gk)>[\s\S]*?<\/(?:Hb|Gr|Gk)>[\s\S]*?<T>/i.test(rawBlob);
  const isShebanqLike = /\u300C[\s\S]*?\u300D|\u3014[\s\S]*?\u3015/.test(rawBlob);
  const isQInterlinear = /<Q(?:\s+[^>]*)?>[\s\S]*?(?:<\/Q>|<q>)/.test(rawBlob);
  const isSupInterlinear = /<sup\b[^>]*>\s*<font\b[^>]*>/i.test(rawBlob) && (RE_HEBREW.test(rawBlob) || RE_GREEK.test(rawBlob));
  const isStudyModule =
    /<BOX>[\s\S]*?<\/?box>/i.test(rawBlob) ||
    /<SELO[A-Za-z0-9_-]*>/i.test(rawBlob) ||
    /\b(ucrt|revelada[\s_-]*omega|estudo|study)\b/i.test(metaHay);

  // Strong unificado
  if (
    /<W[HG]\s*0*\d+/i.test(rawBlob) ||
    /data-strong=["'][HG]\d+/i.test(rawBlob) ||
    /<S[12]H\.?\d+/i.test(rawBlob) ||
    /<ST>\s*[HG]?\d+/i.test(rawBlob) ||
    /WW\([^)]*,\s*\d+/i.test(rawBlob)
  ) {
    features.add('strong');
  }
  // Morfologia unificada
  if (/<WT[^>\s]+>/i.test(rawBlob) || /data-morph=/i.test(rawBlob) || /WW\([^)]*,\s*\d+\s*,\s*[A-Z]/i.test(rawBlob)) {
    features.add('morph');
  }
  if (
    isTotht ||
    isShebanqLike ||
    isQInterlinear ||
    isSupInterlinear ||
    /il-block|shb-morph|class=["'][^"']*il-word/i.test(rawBlob) ||
    (/<WL[^>]+>/.test(rawBlob) && /<WT[^>]+>/.test(rawBlob))
  ) {
    features.add('interlinear');
  }
  if (/<LN\s*[^>]*\d+\.\d+/i.test(rawBlob) || /data-ln=/i.test(rawBlob)) {
    features.add('louw_nida');
  }
  if (/<TWOT[^>]*>/i.test(rawBlob) || /data-twot=/i.test(rawBlob)) {
    features.add('twot');
  }
  if (/<BDB[^>]*>/i.test(rawBlob) || /data-bdb=/i.test(rawBlob)) {
    features.add('bdb');
  }
  if (/<(?:H?GK|GN|Ha|Ga)[^>]*>/i.test(rawBlob) || /data-h?gk=/i.test(rawBlob)) {
    features.add('gk');
  }
  if (/\bFS\d+[A-Z0-9]*\b|<fl\b|data-fs=/i.test(rawBlob)) {
    features.add('fs');
  }
  if (
    /shb-morph|shb-freq|data-she=/i.test(rawBlob) ||
    /\u300C(?:\s*\u300E[^\u300E\u300F]*\u300F)?\s*<w>[\s\S]*?<w>/i.test(rawBlob)
  ) {
    features.add('shebanq');
  }

  // Idiomas originais embutidos na Bíblia
  if (RE_HEBREW.test(rawBlob)) features.add('hebrew');
  if (RE_GREEK.test(rawBlob)) features.add('greek');
  if (RE_SYRIAC.test(rawBlob) || /\b(peshitta|syriac|siriaco)\b/i.test(metaHay)) features.add('syriac');
  if (/\b(aramaic|aramaico|targum)\b/i.test(metaHay)) features.add('aramaic');

  // Novos recursos embutidos (v3)
  if (
    isTotht ||
    RE_TRANSLIT_MARKUP.test(rawBlob) ||
    RE_TRANSLIT_META.test(metaHay) ||
    (isSupInterlinear && /[A-Za-z][ˈ’'ʾʿāēīōūăĕŏḥṭṣš]/i.test(rawBlob))
  ) {
    features.add('translit');
  }
  if (
    isTotht ||
    isShebanqLike ||
    /<WL[^>]+>|data-lemma=|class=["'][^"']*il-lemma/i.test(rawBlob)
  ) {
    features.add('lemma');
  }
  if (
    isTotht ||
    isShebanqLike ||
    isQInterlinear ||
    isSupInterlinear ||
    /data-gloss=|class=["'][^"']*il-gloss/i.test(rawBlob)
  ) {
    features.add('gloss');
  }
  if (RE_FOOTNOTE_MARKUP.test(rawBlob)) {
    features.add('footnotes');
  }
  if (RE_XREF_MARKUP.test(rawBlob)) {
    features.add('xrefs');
  }
  if (
    RE_APPARATUS_MARKUP.test(rawBlob) ||
    /\b(ucrt|apparatus|aparato|critico|critical|variantes?)\b/i.test(metaHay) ||
    (/(?:𝔓|\bP\d{1,3}\b)/.test(rawBlob) && /\b(NA2[78]|UBS[45]|TR|Byz|WH|LXX)\b/.test(rawBlob))
  ) {
    features.add('apparatus');
  }
  if (RE_HEBREW.test(rawBlob) && RE_HEBREW_NIQQUD_CANT.test(rawBlob)) {
    features.add('cantillation');
  }
  if (isGrammarSyntax || /shb-clause|data-syntax=|class=["'][^"']*clause/i.test(rawBlob)) {
    features.add('syntax');
  }
  if (RE_HEADINGS_MARKUP.test(rawBlob)) {
    features.add('headings');
  }
  if (RE_RED_LETTER_MARKUP.test(rawBlob)) {
    features.add('red_letter');
  }
  if (
    RE_MULTIVERSION_BODY.test(rawBlob) ||
    /\b(\d+\s*(?:vers[oõ]es|almeidas?|cat[oó]licas?|tradu[cç][oõ]es|kj|fiel)|multi[\s_-]*vers|paralel[oa])\b/i.test(metaHay)
  ) {
    features.add('multiversion');
  }
  if (RE_MEDIA_MARKUP.test(rawBlob)) {
    features.add('media');
  }

  // Perfil da obra da Bíblia (Gramática tem prioridade para módulos sintáticos como ASo e OpenText)
  let profile = 'bible_text';
  if (isGrammarSyntax) {
    profile = 'grammar';
  } else if (isStudyModule) {
    profile = 'study';
  } else if (features.has('interlinear') || features.has('shebanq')) {
    profile = 'interlinear';
  }

  // Escopo canônico: AT+NT, AT ou NT
  let scope = quick.scope || 'at_nt';
  if (sampled.minBook > 0 && sampled.maxBook > 0) {
    if (sampled.minBook <= 39 && sampled.maxBook >= 40) scope = 'at_nt';
    else if (sampled.maxBook <= 39) scope = 'at';
    else if (sampled.minBook >= 40) scope = 'nt';
  }

  const detLang = details ? String(getFieldCI(details, 'language') || '') : '';
  const metaFallbackLang = normalizeLangCode(detLang || mod.language, metaHay);
  const language = detectLanguageFromText(rawBlob, metaFallbackLang);

  const samples = rows.slice(0, 5).map((r) => {
    const b = Number(getFieldCI(r, 'book')) || 0;
    const c = Number(getFieldCI(r, 'chapter')) || 0;
    const v = Number(getFieldCI(r, 'verse')) || 0;
    const plain = stripTagsToPlain(getFieldCI(r, 'scripture') || '');
    const shortPlain = plain.length > 96 ? `${plain.slice(0, 94).trim()}…` : plain;
    return `Livro ${b} ${c}:${v} — ${shortPlain}`;
  });

  return {
    kind: 'bible',
    path,
    language,
    profile,
    scope,
    features: Array.from(features),
    samples
  };
}

// ============================================================================
// 2. PERFILADOR DE COMENTÁRIOS (.cmt.mybible)
// ============================================================================

async function sampleCommentaryRows(modulePath) {
  const tables = await listTableNamesSafe(modulePath);
  const tableName = tables.includes('commentary')
    ? 'commentary'
    : (tables.includes('comments') ? 'comments' : '');
  if (!tableName) {
    return { rows: [], minBook: 0, maxBook: 0, hasBookIntro: false };
  }

  let minBook = 0;
  let maxBook = 0;
  let hasBookIntro = false;
  let rows = [];

  try {
    const rangeRes = await nativeBridge.queryModule(
      modulePath,
      `SELECT MIN(Book) AS minb, MAX(Book) AS maxb, SUM(CASE WHEN Chapter = 0 THEN 1 ELSE 0 END) AS intros FROM ${tableName} WHERE Book > 0`,
      []
    );
    const r0 = extractRows(rangeRes)[0];
    if (r0) {
      minBook = Number(getFieldCI(r0, 'minb')) || 0;
      maxBook = Number(getFieldCI(r0, 'maxb')) || 0;
      hasBookIntro = (Number(getFieldCI(r0, 'intros')) || 0) > 0;
    }

    const sampleRes = await nativeBridge.queryModule(
      modulePath,
      `SELECT Book, Chapter, FromVerse, ToVerse, Data FROM ${tableName} WHERE LENGTH(Data) > 30 LIMIT 14`,
      []
    );
    rows = extractRows(sampleRes);
    if (!rows.length) {
      const fbRes = await nativeBridge.queryModule(
        modulePath,
        `SELECT Book, Chapter, FromVerse, ToVerse, Data FROM ${tableName} LIMIT 10`,
        []
      );
      rows = extractRows(fbRes);
    }
  } catch (err) {
    return { rows: [], minBook, maxBook, hasBookIntro };
  }

  return { rows, minBook, maxBook, hasBookIntro };
}

export async function profileCommentaryModule(mod) {
  const quick = inferQuickProfile(mod);
  const path = mod && mod.path;
  if (!path) return quick;

  const [details, sampled] = await Promise.all([
    readDetailsRowSafe(path),
    sampleCommentaryRows(path)
  ]);

  const rows = sampled.rows || [];
  const rawBlob = rows.map((r) => String(getFieldCI(r, 'data') || '').slice(0, 900)).join('\n');
  const metaHay = [
    mod.abbr || '',
    mod.title || '',
    mod.fileName || '',
    mod.description || '',
    details ? String(getFieldCI(details, 'title') || '') : '',
    details ? String(getFieldCI(details, 'description') || '') : ''
  ].join(' ');

  const features = new Set();
  if (RE_HEBREW.test(rawBlob)) features.add('hebrew');
  if (RE_GREEK.test(rawBlob)) features.add('greek');
  if (/\b(aramaic|aramaico)\b/i.test(metaHay)) features.add('aramaic');
  if (RE_SYRIAC.test(rawBlob) || /\b(syriac|siriaco|peshitta)\b/i.test(metaHay)) features.add('syriac');
  if (RE_TRANSLIT_MARKUP.test(rawBlob) || RE_TRANSLIT_DICT_TEXT.test(rawBlob)) features.add('translit');
  if (/<W[HG]\s*0*\d+|\b[HG]\d{3,4}\b/i.test(rawBlob)) features.add('strong');
  if (RE_XREF_MARKUP.test(rawBlob) || /\b(?:Gn|Ex|Êx|Sl|Is|Mt|Mc|Lc|Jo|At|Rm|1Co|Ap|Gen|Matt|Rom)\s*\.?\s*\d{1,3}:\d{1,3}/i.test(rawBlob)) {
    features.add('xrefs');
  }
  if (sampled.hasBookIntro) features.add('book_intro');
  if (RE_APPARATUS_MARKUP.test(rawBlob) || /\b(manuscrito|manuscript|variante|texto critico|NA2[78]|UBS[45]|LXX)\b/i.test(rawBlob)) {
    features.add('apparatus');
  }
  if (RE_MEDIA_MARKUP.test(rawBlob)) features.add('media');

  let scope = quick.scope || 'at_nt';
  if (sampled.minBook > 0 && sampled.maxBook > 0) {
    if (sampled.minBook <= 39 && sampled.maxBook >= 40) scope = 'at_nt';
    else if (sampled.maxBook <= 39) scope = 'at';
    else if (sampled.minBook >= 40) scope = 'nt';
  }

  const detLang = details ? String(getFieldCI(details, 'language') || '') : '';
  const fallbackLang = normalizeLangCode(detLang || mod.language, metaHay);
  const language = detectLanguageFromText(rawBlob, fallbackLang);

  let profile = quick.profile || 'commentary';
  if (profile === 'commentary' && (features.has('greek') || features.has('hebrew') || features.has('apparatus'))) {
    profile = 'exegetical';
  }

  const samples = rows.slice(0, 5).map((r) => {
    const b = Number(getFieldCI(r, 'book')) || 0;
    const c = Number(getFieldCI(r, 'chapter')) || 0;
    const v1 = Number(getFieldCI(r, 'fromverse')) || 0;
    const plain = stripTagsToPlain(getFieldCI(r, 'data') || '');
    const shortPlain = plain.length > 96 ? `${plain.slice(0, 94).trim()}…` : plain;
    const refLbl = c === 0 ? `Livro ${b} (Intro)` : `Livro ${b} ${c}:${v1 || 1}`;
    return `${refLbl} — ${shortPlain}`;
  });

  return {
    kind: 'commentary',
    path,
    language,
    profile,
    scope,
    features: Array.from(features),
    samples
  };
}

// ============================================================================
// 3. PERFILADOR DE DICIONÁRIOS (.dct.mybible e internos)
// ============================================================================

async function sampleDictionaryRows(modulePath) {
  let total = 0;
  try {
    const cntRes = await nativeBridge.queryModule(modulePath, 'SELECT COUNT(*) AS cnt FROM dictionary', []);
    const r0 = extractRows(cntRes)[0];
    total = Number(getFieldCI(r0, 'cnt')) || 0;
  } catch (err) {
    return { total: 0, rows: [] };
  }

  if (total <= 0) return { total: 0, rows: [] };

  const offsets = total <= 48
    ? [0]
    : [0, Math.floor(total * 0.45), Math.max(0, total - 18)];

  const allRows = [];
  const seenWords = new Set();

  for (const off of offsets) {
    try {
      const sql = total <= 48
        ? 'SELECT word, data FROM dictionary LIMIT 48'
        : 'SELECT word, data FROM dictionary LIMIT 18 OFFSET ?';
      const params = total <= 48 ? [] : [off];
      const res = await nativeBridge.queryModule(modulePath, sql, params);
      for (const row of extractRows(res)) {
        const w = String(getFieldCI(row, 'word') || '').trim();
        const d = String(getFieldCI(row, 'data') || '').trim();
        if (!w || seenWords.has(w)) continue;
        seenWords.add(w);
        allRows.push({ word: w, data: d });
      }
    } catch (err) {
      // Continua para próximo lote
    }
  }

  return { total, rows: allRows };
}

function classifyDictionaryWordKey(word, { metaHay = '', dataBlob = '', contentLang = '' } = {}) {
  const w = String(word || '').trim();
  if (!w) return '';

  if (RE_INTERNAL_CHAPTER_KEY.test(w)) return '';

  if (/^[HG]0*\d+[a-z]?$/i.test(w)) return 'strong';
  if (/^FS\d+[A-Z0-9]*$/i.test(w)) return 'fs';
  if (/^(?:GK|HGK)\s*0*\d+/i.test(w)) return 'gk';
  if (/^(?:TWOT)\s*\d+/i.test(w)) return 'twot';
  if (/^(?:BDB)\s*\d+/i.test(w)) return 'bdb';

  if (
    /^(?:V|N|A|P|R|D|T|C|I|X)-[A-Z0-9-]{2,12}$/.test(w) ||
    /^(?:V|N|A|P|R|D|T)\.[A-Z0-9.]{2,12}$/.test(w) ||
    /^(?:H[NVACPRTD][a-z0-9]{2,9}|TH\d+)$/.test(w)
  ) {
    return 'morph';
  }

  if (RE_SYRIAC.test(w)) return 'syriac';
  if (RE_HEBREW.test(w)) return 'hebrew';
  if (RE_GREEK.test(w)) return 'greek';

  if (/^\d{1,4}\.\d{1,3}[a-z]?$/i.test(w)) {
    if (/\blouw|nida\b/i.test(metaHay)) return 'louw_nida';
    if (/\btwot\b/i.test(metaHay) || /\btwot\b/i.test(dataBlob)) return 'twot';
    if (/\bbdb\b/i.test(metaHay)) return 'bdb';
    return 'louw_nida';
  }

  if (/^\d{1,5}[a-z]?$/i.test(w)) {
    if (/\btwot\b/i.test(metaHay) || /N[úu]mero TWOT|TWOT derivado/i.test(dataBlob)) return 'twot';
    if (/\bbdb\b/i.test(metaHay)) return 'bdb';
    if (/\b(gk|hgk|goodrick|kohlenberger)\b/i.test(metaHay)) return 'gk';
    if (/\bstrong/i.test(metaHay)) return 'strong';
    return '';
  }

  if (/[A-Za-zÀ-ÿ]{2,}/.test(w)) {
    if (contentLang === 'pt') return '';
    if (contentLang === 'en') return 'word_en';
    if (contentLang === 'es') return 'word_es';
    return 'word_other';
  }

  return '';
}

export async function profileDictionaryModule(mod) {
  const quick = inferQuickProfile(mod);
  const path = mod && mod.path;
  if (!path) return quick;

  const [details, tables, sampled] = await Promise.all([
    readDetailsRowSafe(path),
    listTableNamesSafe(path),
    sampleDictionaryRows(path)
  ]);

  const rows = sampled.rows || [];
  const dataBlob = rows.slice(0, 16).map((r) => r.data.slice(0, 600)).join('\n');
  const metaHay = [
    mod.abbr || '',
    mod.title || '',
    mod.fileName || '',
    mod.description || '',
    details ? String(getFieldCI(details, 'title') || '') : '',
    details ? String(getFieldCI(details, 'abbreviation') || '') : '',
    details ? String(getFieldCI(details, 'description') || '') : ''
  ].join(' ');

  const detLang = details ? String(getFieldCI(details, 'language') || '') : '';
  const fallbackLang = normalizeLangCode(detLang || mod.language, metaHay);
  const language = detectLanguageFromText(dataBlob, fallbackLang);

  const keyHits = new Map();
  let strongHebCount = 0;
  let strongGrkCount = 0;

  for (const r of rows) {
    if (/^H0*\d+[a-z]?$/i.test(r.word)) strongHebCount++;
    if (/^G0*\d+[a-z]?$/i.test(r.word)) strongGrkCount++;
    const k = classifyDictionaryWordKey(r.word, { metaHay, dataBlob, contentLang: language });
    if (!k) continue;
    keyHits.set(k, (keyHits.get(k) || 0) + 1);
  }

  const keys = new Set();
  for (const [k, count] of keyHits.entries()) {
    if (count >= 2 || rows.length <= 6) {
      keys.add(k);
    }
  }

  if (strongHebCount >= 2 || keys.has('twot') || keys.has('bdb')) keys.add('hebrew');
  if (strongGrkCount >= 2 || keys.has('louw_nida')) keys.add('greek');
  if (/\b(aramaic|aramaico)\b/i.test(metaHay)) keys.add('aramaic');
  if (/\b(syriac|siriaco|peshitta)\b/i.test(metaHay) || RE_SYRIAC.test(dataBlob)) keys.add('syriac');

  // Recursos embutidos nos verbetes de dicionário (v3)
  if (RE_TRANSLIT_MARKUP.test(dataBlob) || RE_TRANSLIT_DICT_TEXT.test(dataBlob)) keys.add('translit');
  if (RE_XREF_MARKUP.test(dataBlob)) keys.add('xrefs');
  if (RE_MEDIA_MARKUP.test(dataBlob)) keys.add('media');

  if (language === 'pt') {
    keys.delete('word_pt');
  }

  const hasVerseTable = tables.includes('verse');
  let profile = 'bible_dict';

  if (classifyCompanionDictionary(mod) || hasVerseTable || /\b(priberam|aurelio|houaiss|michaelis|dicio|webster|oxford|merriam|rae)\b/i.test(metaHay)) {
    profile = 'dictionary';
  } else if (keys.has('morph') || /\b(morph|morf|rmac|robinson|gramat|grammar)\b/i.test(metaHay)) {
    profile = 'morphological';
  } else if (/\b(encicloped|encycloped|isbe|champlin)\b/i.test(metaHay)) {
    profile = 'encyclopedia';
  } else if (
    keys.has('strong') ||
    keys.has('hebrew') ||
    keys.has('greek') ||
    keys.has('aramaic') ||
    keys.has('syriac') ||
    keys.has('louw_nida') ||
    keys.has('twot') ||
    keys.has('bdb') ||
    keys.has('gk')
  ) {
    profile = 'lexicon';
  }

  const samples = rows.slice(0, 6).map((r) => {
    const snippet = stripTagsToPlain(r.data);
    const shortSnip = snippet.length > 74 ? `${snippet.slice(0, 72).trim()}…` : snippet;
    return shortSnip ? `${r.word} — ${shortSnip}` : r.word;
  });

  return {
    kind: 'dictionary',
    path,
    language,
    profile,
    keys: Array.from(keys),
    samples
  };
}

/**
 * Busca 5 amostras reais sob demanda de qualquer módulo (Bíblia, Comentário ou Dicionário).
 */
export async function fetchModuleQuickSamples(mod) {
  if (!mod || !mod.path) return [];
  try {
    const isDict = mod.resourceKind === 'dictionary' || Boolean(mod.isInternalDictionary);
    const isCmt = mod.resourceKind === 'commentary';
    const profiled = isDict
      ? await profileDictionaryModule(mod)
      : (isCmt ? await profileCommentaryModule(mod) : await profileBibleModule(mod));
    return Array.isArray(profiled && profiled.samples) ? profiled.samples.slice(0, 5) : [];
  } catch (err) {
    appLogger.warn('MOD_PROFILER', `Falha ao ler amostra de ${mod.fileName || mod.path}`, err);
    return [];
  }
}

/**
 * Executa o escaneamento em lote de Bíblias, Comentários e/ou Dicionários com progresso e cancelamento.
 * Nunca sobrescreve marcações manuais salvas pelo usuário.
 * Quando `includeLegacySchema = true`, reescaneia também módulos já verificados antes da v3
 * para detectar Transliteração e os novos recursos embutidos.
 */
export async function scanModulesCapabilities(modules, {
  onlyUnscanned = true,
  includeLegacySchema = false,
  concurrency = 3,
  signal = null,
  onProgress = null
} = {}) {
  const all = Array.isArray(modules) ? modules.filter((m) => m && m.path) : [];
  let queue;
  if (!onlyUnscanned) {
    queue = all.slice();
  } else if (includeLegacySchema) {
    queue = all.filter((m) => !hasLatestFeatureScan(m.path));
  } else {
    queue = all.filter((m) => !hasScannedProfile(m.path));
  }

  const total = queue.length;
  let done = 0;
  let updated = 0;

  if (!total) {
    if (typeof onProgress === 'function') {
      onProgress({ done: 0, total: 0, percent: 100, currentLabel: '' });
    }
    return { total: 0, done: 0, updated: 0 };
  }

  let cursor = 0;
  const workerCount = Math.max(1, Math.min(concurrency, total));

  async function worker() {
    while (cursor < total) {
      if (signal && signal.aborted) return;
      const mod = queue[cursor++];
      if (!mod) continue;
      const label = mod.abbr || mod.title || mod.fileName || '';
      try {
        const isDict = mod.resourceKind === 'dictionary' || Boolean(mod.isInternalDictionary);
        const isCmt = mod.resourceKind === 'commentary';
        const detected = isDict
          ? await profileDictionaryModule(mod)
          : (isCmt ? await profileCommentaryModule(mod) : await profileBibleModule(mod));
        if (signal && signal.aborted) return;
        if (detected) {
          saveAutoModuleProfile(mod.path, detected, { forceOverwriteManual: false });
          updated++;
        }
      } catch (err) {
        appLogger.warn('MOD_PROFILER', `Erro ao perfilar módulo ${label}`, err);
      } finally {
        done++;
        if (typeof onProgress === 'function' && !(signal && signal.aborted)) {
          onProgress({
            done,
            total,
            percent: Math.round((done / Math.max(1, total)) * 100),
            currentLabel: label
          });
        }
      }
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return { total, done, updated };
}

// FIM module-profiler.js

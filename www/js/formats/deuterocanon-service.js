/**
 * Serviço de Livros e Passagens Deuterocanônicas (Bíblia Católica) — v1.0.
 * - Detecta automaticamente Bíblias MySword instaladas que contenham os 7 livros deuterocanônicos
 *   (Tobias, Judite, Sabedoria, Eclesiástico, Baruque, 1–2 Macabeus) e/ou acréscimos de
 *   Daniel (Dn 3:24–90, Dn 13–14) e Ester (Et 10:4–13, Et 11–16).
 * - Também suporta banco offline complementar em português (`www/data/deuterocanon-pt.json`,
 *   gerado automaticamente no build) quando a Bíblia ativa não contém a passagem.
 * - Suplementar só entra em Bíblia católica (ordem do Fabio, 18/12/2026):
 *   Bíblia protestante lista só os livros dela, sem opções católicas emprestadas.
 *   Leitura deuterocanônica já aberta/explícita (ex.: Susana/Bel pela catena)
 *   continua carregando o capítulo pedido — o que some é a opção na lista.
 * - Marca livros, capítulos e versículos deuterocanônicos com `isDeuterocanonical: true`
 *   para diferenciação visual imediata por cor no leitor e no seletor de passagens.
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { loadEbAppJson } from './ebapp.js';
import { store } from '../core/store.js';
import {
  DEUTEROCANON_IDS,
  isDeuterocanonicalBook,
  isDeuterocanonicalChapter,
  isDeuterocanonicalVerse,
  getExtraDeuterocanonChapters
} from '../core/canon.js';
import { formatMySwordScripture } from './mysword-bible.js';

let builtinDataCache = null;
let builtinLoadPromise = null;
let installedScanCache = null;
let installedScanPromise = null;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getRowField(row, targetLower) {
  if (!row || typeof row !== 'object') return undefined;
  for (const key of Object.keys(row)) {
    if (key.toLowerCase() === targetLower) return row[key];
  }
  return undefined;
}

function priorityScoreForCatholicBible(mod) {
  const hay = `${mod.abbr || ''} ${mod.title || ''} ${mod.fileName || ''}`.toLowerCase();
  if (/jerusal[eé]m|\bbj\b/.test(hay)) return 100;
  if (/cnbb/.test(hay)) return 95;
  if (/ave\s*maria|\bam\b/.test(hay)) return 90;
  if (/pastoral/.test(hay)) return 85;
  if (/difusora|capuchinho/.test(hay)) return 82;
  if (/matos\s*soares|cat[oó]lic/.test(hay)) return 75;
  if (/pt|br|portugu/.test(hay) || /^pt/i.test(mod.language || '')) return 60;
  return 20;
}


// Bíblias católicas da lista de módulos do Fabio (documento de 17/12/2026):
// Jerusalém, Ave Maria, Aparecida, CNBB, Edição Pastoral, Difusora
// Capuchinhos, Paulinas, Figueiredo, Vulgata/Nova Vulgata e Septuaginta.
// Nome é só apoio: o critério principal é o módulo ter deuterocanônico
// de verdade (livro 67+ ou acréscimo de Daniel/Ester) na varredura.
const CATHOLIC_NAME_RE = /jerusal[eé]m|ave\s*maria|aparecida|\bcnbb\b|edi[cç][aã]o\s*pastoral|difusora|capuchinho|paulinas|matos\s*soares|figueiredo|vulgat|septuagint|douay|cat[oó]lic|\btob\b|et[ií]ope/i;

export function bibleNameDeclaresCatholic(mod) {
  if (!mod) return false;
  const hay = `${mod.abbr || ''} ${mod.title || ''} ${mod.fileName || ''}`;
  return CATHOLIC_NAME_RE.test(hay);
}

/**
 * A Bíblia ativa é católica para fins de suplementar deuterocanônico?
 * Sim se: já tem livro deuterocanônico na lista nativa, ou a varredura
 * achou deuterocanônico/acréscimo dentro do próprio módulo, ou o nome é
 * de edição católica conhecida. Protestante (ex.: JFA/ARC) = não.
 */
// Resultado por módulo da checagem católica (path -> boolean). Sem isto,
// abrir uma passagem numa Bíblia protestante (ex.: JFA) disparava a
// varredura de TODAS as Bíblias instaladas (234 x 3 consultas pela ponte
// nativa, saturando o executor de 4 threads) só para concluir "não é
// católica" — a tela ficava presa em "Abrindo a passagem..." (relato do
// Fabio, 20/12/2026 22:56, 1Pe 3:1). A pergunta é sobre UM módulo:
// uma consulta combinada nele basta, com cache por caminho.
const catholicCheckCache = new Map();

async function moduleHasDeuterocanonContent(path) {
  if (catholicCheckCache.has(path)) return catholicCheckCache.get(path);
  let result = false;
  try {
    const res = await nativeBridge.queryModule(
      path,
      'SELECT ' +
      '(SELECT COUNT(*) FROM Bible WHERE Book >= 67) AS dcBooks, ' +
      '(SELECT MAX(Chapter) FROM Bible WHERE Book = 27) AS maxDnChap, ' +
      '(SELECT MAX(Verse) FROM Bible WHERE Book = 27 AND Chapter = 3) AS maxDn3, ' +
      '(SELECT MAX(Chapter) FROM Bible WHERE Book = 17) AS maxEtChap, ' +
      '(SELECT MAX(Verse) FROM Bible WHERE Book = 17 AND Chapter = 10) AS maxEt10'
    );
    const row = Array.isArray(res && res.rows) && res.rows[0] ? res.rows[0] : null;
    if (row) {
      result = (Number(getRowField(row, 'dcbooks')) || 0) > 0
        || (Number(getRowField(row, 'maxdnchap')) || 0) >= 13
        || (Number(getRowField(row, 'maxdn3')) || 0) > 33
        || (Number(getRowField(row, 'maxetchap')) || 0) >= 11
        || (Number(getRowField(row, 'maxet10')) || 0) >= 4;
    }
  } catch (err) {
    result = false;
  }
  catholicCheckCache.set(path, result);
  return result;
}

export async function isCatholicBibleForDeuterocanon(activeBible, nativeBooks = []) {
  if (!activeBible) return false;
  const native = Array.isArray(nativeBooks) ? nativeBooks.map((n) => Number(n)) : [];
  if (native.some((n) => n >= 67)) return true;
  if (bibleNameDeclaresCatholic(activeBible)) return true;
  if (!activeBible.path || activeBible.formatId !== 'mysword_bbl') return false;
  return moduleHasDeuterocanonContent(activeBible.path);
}

const mixedDcCache = new Map();

function getMixedDcRowField(row, targetLower) {
  if (!row || typeof row !== 'object') return undefined;
  for (const key of Object.keys(row)) {
    if (key.toLowerCase() === targetLower) return row[key];
  }
  return undefined;
}

/**
 * Detecta acréscimos deuterocanônicos misturados numa Bíblia MySword
 * (Daniel 13-14 / Dn 3 longo e Ester longo), para o seletor de
 * passagens marcar os capítulos certos. Movido do nav-modal no lote
 * A20b (SQL fora da UI), com as mesmas consultas e cache por caminho.
 * Entrada: módulo Bíblia e lista de livros disponíveis.
 * Saída: { hasDanielDc, hasEstherDc } (falso sem módulo/livro ou em erro).
 */
export async function detectModuleMixedDeuterocanon(bible, books) {
  const empty = { hasDanielDc: false, hasEstherDc: false };
  if (!bible || !bible.path || bible.formatId !== 'mysword_bbl') return empty;

  const cacheKey = bible.path;
  if (mixedDcCache.has(cacheKey)) {
    return mixedDcCache.get(cacheKey);
  }

  const hasDn = Array.isArray(books) && books.includes(27);
  const hasEt = Array.isArray(books) && books.includes(17);
  if (!hasDn && !hasEt) {
    mixedDcCache.set(cacheKey, empty);
    return empty;
  }

  try {
    const [dnRes, etRes] = await Promise.all([
      hasDn
        ? nativeBridge.queryModule(
            bible.path,
            'SELECT MAX(Chapter) AS maxC, MAX(CASE WHEN Chapter = 3 THEN Verse ELSE 0 END) AS maxV3 FROM Bible WHERE Book = 27'
          ).catch(() => null)
        : Promise.resolve(null),
      hasEt
        ? nativeBridge.queryModule(
            bible.path,
            'SELECT MAX(Chapter) AS maxC, MAX(CASE WHEN Chapter = 10 THEN Verse ELSE 0 END) AS maxV10 FROM Bible WHERE Book = 17'
          ).catch(() => null)
        : Promise.resolve(null)
    ]);

    const dnRow = Array.isArray(dnRes && dnRes.rows) && dnRes.rows[0] ? dnRes.rows[0] : null;
    const etRow = Array.isArray(etRes && etRes.rows) && etRes.rows[0] ? etRes.rows[0] : null;

    const maxDnC = dnRow ? (Number(getMixedDcRowField(dnRow, 'maxc')) || 0) : 0;
    const maxDnV3 = dnRow ? (Number(getMixedDcRowField(dnRow, 'maxv3')) || 0) : 0;
    const maxEtC = etRow ? (Number(getMixedDcRowField(etRow, 'maxc')) || 0) : 0;
    const maxEtV10 = etRow ? (Number(getMixedDcRowField(etRow, 'maxv10')) || 0) : 0;

    const result = {
      hasDanielDc: maxDnC >= 13 || maxDnV3 > 33,
      hasEstherDc: maxEtC >= 11 || maxEtV10 > 3
    };
    mixedDcCache.set(cacheKey, result);
    return result;
  } catch (err) {
    return empty;
  }
}

export function clearDeuterocanonCache() {
  mixedDcCache.clear();
  catholicCheckCache.clear();
  installedScanCache = null;
  installedScanPromise = null;
  // O cache persistido da varredura NÃO é apagado aqui: ele é validado
  // pela assinatura das Bíblias instaladas (caminhos + modificação), e
  // apagá-lo a cada saída de foco fazia a varredura completa (centenas
  // de consultas) voltar no caminho de abertura. Fontes mudadas geram
  // assinatura nova e a varredura refaz sozinha.
}

// Varredura das Bíblias católicas persistida (mesmo padrão das
// epígrafes): sem isto, cada abertura do aplicativo — e cada volta de
// segundo plano, que limpa caches — repetia 3 consultas por Bíblia
// instalada antes de listar livros suplementares/opções de fonte.
const CATHOLIC_SCAN_CACHE_KEY = 'estudo_biblico_catholic_bibles_cache_v1';

function buildBiblesSignature(bibles) {
  return `${bibles.length}|${bibles
    .map((b) => `${b.path || ''}:${Number(b.lastModified) || 0}`)
    .sort()
    .join('\n')}`;
}

function readPersistedCatholicScan(bibles) {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(CATHOLIC_SCAN_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.hits)) return null;
    if (parsed.sig !== buildBiblesSignature(bibles)) return null;
    return parsed.hits;
  } catch (err) {
    return null;
  }
}

function writePersistedCatholicScan(bibles, hits) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(CATHOLIC_SCAN_CACHE_KEY, JSON.stringify({
      sig: buildBiblesSignature(bibles),
      savedAt: Date.now(),
      hits
    }));
  } catch (err) {
    // Ignora limite de quota
  }
}

export async function ensureBuiltinDeuterocanonLoaded() {
  if (builtinDataCache !== null) return builtinDataCache;
  if (builtinLoadPromise) return builtinLoadPromise;

  builtinLoadPromise = (async () => {
    try {
      const json = await loadEbAppJson('deuterocanonicos', 'dados');
      if (json && typeof json === 'object' && json.books && typeof json.books === 'object') {
        builtinDataCache = json;
        return json;
      }
      builtinDataCache = false;
      return false;
    } catch (err) {
      builtinDataCache = false;
      return false;
    } finally {
      builtinLoadPromise = null;
    }
  })();

  return builtinLoadPromise;
}

/**
 * Inspeciona todas as Bíblias MySword instaladas para descobrir quais possuem:
 * - Os 7 livros deuterocanônicos (IDs 67–73)
 * - Capítulos extras de Daniel (13–14) e Cântico dos Três Jovens (Dn 3:24–90)
 * - Capítulos extras de Ester (11–16) e Ester 10:4+
 */
export async function scanInstalledCatholicBibles() {
  if (installedScanCache) return installedScanCache;
  if (installedScanPromise) return installedScanPromise;

  installedScanPromise = (async () => {
    const bibles = store.getBibles().filter((m) => m && m.formatId === 'mysword_bbl' && m.path);
    const persisted = readPersistedCatholicScan(bibles);
    if (persisted) {
      installedScanCache = persisted;
      installedScanPromise = null;
      return persisted;
    }
    const hits = [];

    const concurrency = 4;
    let cursor = 0;

    async function worker() {
      while (cursor < bibles.length) {
        const mod = bibles[cursor++];
        try {
          const [dcRes, dnRes, etRes] = await Promise.all([
            nativeBridge.queryModule(
              mod.path,
              'SELECT DISTINCT Book FROM Bible WHERE Book >= 67 ORDER BY Book ASC'
            ).catch(() => null),
            nativeBridge.queryModule(
              mod.path,
              'SELECT MAX(Chapter) AS maxChap, MAX(CASE WHEN Chapter = 3 THEN Verse ELSE 0 END) AS maxDn3 FROM Bible WHERE Book = 27'
            ).catch(() => null),
            nativeBridge.queryModule(
              mod.path,
              'SELECT MAX(Chapter) AS maxChap, MAX(CASE WHEN Chapter = 10 THEN Verse ELSE 0 END) AS maxEt10 FROM Bible WHERE Book = 17'
            ).catch(() => null)
          ]);

          const dcBooks = (Array.isArray(dcRes && dcRes.rows) ? dcRes.rows : [])
            .map((r) => Number(getRowField(r, 'book')))
            .filter((n) => Number.isFinite(n) && n >= 67);

          const dnRow = Array.isArray(dnRes && dnRes.rows) && dnRes.rows[0] ? dnRes.rows[0] : null;
          const etRow = Array.isArray(etRes && etRes.rows) && etRes.rows[0] ? etRes.rows[0] : null;

          const maxDnChap = dnRow ? (Number(getRowField(dnRow, 'maxchap')) || 0) : 0;
          const maxDn3 = dnRow ? (Number(getRowField(dnRow, 'maxdn3')) || 0) : 0;
          const maxEtChap = etRow ? (Number(getRowField(etRow, 'maxchap')) || 0) : 0;
          const maxEt10 = etRow ? (Number(getRowField(etRow, 'maxet10')) || 0) : 0;

          const hasDanielExtra = maxDnChap >= 13;
          const hasDaniel3Extra = maxDn3 > 33;
          const hasEstherExtra = maxEtChap >= 11;
          const hasEsther10Extra = maxEt10 >= 4;

          if (dcBooks.length || hasDanielExtra || hasDaniel3Extra || hasEstherExtra || hasEsther10Extra) {
            hits.push({
              path: mod.path,
              abbr: mod.abbr || mod.title || mod.fileName || 'Bíblia Católica',
              title: mod.title || mod.abbr || mod.fileName || 'Bíblia Católica',
              dcBooks,
              dcBooksCount: dcBooks.length,
              hasDanielExtra,
              hasDaniel3Extra,
              hasEstherExtra,
              hasEsther10Extra,
              maxDnChap,
              maxDn3,
              maxEtChap,
              maxEt10,
              score:
                priorityScoreForCatholicBible(mod) +
                (dcBooks.length * 4) +
                (hasDanielExtra ? 12 : 0) +
                (hasDaniel3Extra ? 8 : 0) +
                (hasEstherExtra ? 12 : 0) +
                (hasEsther10Extra ? 6 : 0)
            });
          }
        } catch (err) {
          // Ignora módulos com erro de leitura
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(concurrency, bibles.length) }, () => worker()));
    hits.sort((a, b) => b.score - a.score);
    writePersistedCatholicScan(bibles, hits);
    installedScanCache = hits;
    installedScanPromise = null;
    return hits;
  })();

  return installedScanPromise;
}

export async function getDeuterocanonSourceOptions() {
  const [installed, builtin] = await Promise.all([
    scanInstalledCatholicBibles().catch(() => []),
    ensureBuiltinDeuterocanonLoaded().catch(() => false)
  ]);

  const options = [
    {
      id: 'auto',
      label: installed.length
        ? `Automático (${installed[0].abbr}${builtin ? ' + Banco PT-BR' : ''})`
        : (builtin ? `Automático (${builtin.sourceLabel || 'Banco Católico PT-BR'})` : 'Automático')
    }
  ];

  for (const item of installed) {
    const details = [];
    if (item.dcBooksCount) details.push(`${item.dcBooksCount} livros`);
    if (item.hasDanielExtra || item.hasDaniel3Extra) details.push('Dn+');
    if (item.hasEstherExtra || item.hasEsther10Extra) details.push('Et+');
    options.push({
      id: item.path,
      label: `${item.abbr} (${details.join(' · ') || 'Católica'})`
    });
  }

  if (builtin) {
    options.push({
      id: 'builtin',
      label: builtin.sourceLabel || 'Bíblia Católica PT-BR (Banco integrado)'
    });
  }

  return { options, installed, hasBuiltin: Boolean(builtin) };
}

export async function getDeuterocanonDiagnosticSummary() {
  const [installed, builtin] = await Promise.all([
    scanInstalledCatholicBibles().catch(() => []),
    ensureBuiltinDeuterocanonLoaded().catch(() => false)
  ]);

  const lines = [];
  if (installed.length) {
    for (const it of installed.slice(0, 5)) {
      const parts = [
        `${it.dcBooksCount} ${Number(it.dcBooksCount)===1?'livro':'livros'} DC`,
        `Dn 13–14: ${it.hasDanielExtra ? 'Sim' : 'Não'}`,
        `Dn 3:24–90: ${it.hasDaniel3Extra ? 'Sim' : 'Não'}`,
        `Et 11–16: ${it.hasEstherExtra ? 'Sim' : 'Não'}`,
        `Et 10:4+: ${it.hasEsther10Extra ? 'Sim' : 'Não'}`
      ];
      lines.push(`${it.abbr}: ${parts.join(' · ')}`);
    }
  } else {
    lines.push('Nenhuma Bíblia MySword com livros 67–73 detectada.');
  }
  if (builtin) {
    lines.push(`Banco integrado: ${builtin.sourceLabel || 'PT-BR'} disponível.`);
  }
  return lines;
}

async function resolveOrderedSourceCandidates(excludePath = '') {
  const prefs = store.getPrefs();
  const preferred = prefs.deuterocanonSource || 'auto';
  const [installed, builtin] = await Promise.all([
    scanInstalledCatholicBibles().catch(() => []),
    ensureBuiltinDeuterocanonLoaded().catch(() => false)
  ]);

  const list = [];

  if (preferred === 'builtin') {
    if (builtin) list.push({ kind: 'builtin', data: builtin, label: builtin.sourceAbbr || 'Católica PT' });
    for (const it of installed) {
      if (it.path !== excludePath) list.push({ kind: 'module', info: it, label: it.abbr });
    }
    return list;
  }

  if (preferred !== 'auto') {
    const exact = installed.find((it) => it.path === preferred);
    if (exact && exact.path !== excludePath) {
      list.push({ kind: 'module', info: exact, label: exact.abbr });
    }
  }

  for (const it of installed) {
    if (it.path === excludePath) continue;
    if (!list.some((x) => x.kind === 'module' && x.info.path === it.path)) {
      list.push({ kind: 'module', info: it, label: it.abbr });
    }
  }

  if (builtin) {
    list.push({ kind: 'builtin', data: builtin, label: builtin.sourceAbbr || 'Católica PT' });
  }

  return list;
}

function getBuiltinChaptersForBook(builtin, bookId) {
  if (!builtin || !builtin.books) return [];
  const bObj = builtin.books[String(bookId)];
  if (!bObj || typeof bObj !== 'object') return [];
  return Object.keys(bObj)
    .map((k) => Number(k))
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);
}

function getBuiltinVerses(builtin, bookId, chapter, label) {
  if (!builtin || !builtin.books) return [];
  const bObj = builtin.books[String(bookId)];
  const cObj = bObj && bObj[String(chapter)];
  if (!cObj || typeof cObj !== 'object') return [];

  const nums = Object.keys(cObj)
    .map((k) => Number(k))
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);

  const maxV = nums.length ? nums[nums.length - 1] : 0;

  return nums.map((vn) => {
    const rawText = String(cObj[String(vn)] || '').trim();
    return {
      book: Number(bookId),
      chapter: Number(chapter),
      verse: vn,
      raw: rawText,
      html: escapeHtml(rawText),
      headings: [],
      footnotes: [],
      studyNotes: [],
      isDeuterocanonical: isDeuterocanonicalVerse(bookId, chapter, vn, maxV),
      isSupplemental: true,
      deuterocanonSourceLabel: label || (builtin.sourceAbbr || 'Católica PT')
    };
  });
}

async function queryModuleChapterVerses(modulePath, bookId, chapter, options, sourceLabel) {
  const res = await nativeBridge.queryModule(
    modulePath,
    'SELECT Verse, Scripture FROM Bible WHERE Book = ? AND Chapter = ? ORDER BY Verse ASC',
    [Number(bookId), Number(chapter)]
  );
  const rows = Array.isArray(res && res.rows) ? res.rows : [];
  if (!rows.length) return [];

  const maxV = rows.reduce((acc, r) => Math.max(acc, Number(getRowField(r, 'verse')) || 0), 0);

  return rows.map((row) => {
    const verseNum = Number(getRowField(row, 'verse')) || 0;
    const raw = String(getRowField(row, 'scripture') || '');
    const parsed = formatMySwordScripture(raw, {
      ...options,
      modulePath,
      bookId: Number(bookId),
      chapter: Number(chapter),
      verseNum
    });
    return {
      book: Number(bookId),
      chapter: Number(chapter),
      verse: verseNum,
      raw,
      html: parsed.html,
      headings: parsed.headings,
      footnotes: parsed.footnotes,
      studyNotes: parsed.studyNotes,
      isDeuterocanonical: isDeuterocanonicalVerse(bookId, chapter, verseNum, maxV),
      isSupplemental: true,
      deuterocanonSourceLabel: sourceLabel || 'Católica'
    };
  });
}

/**
 * Retorna os livros deuterocanônicos que podem ser acrescentados à lista de livros da Bíblia ativa.
 */
export async function getSupplementalBooksForBible(activeBible, nativeBooks = []) {
  const prefs = store.getPrefs();
  if (prefs.showDeuterocanon === false) return [];

  const nativeSet = new Set((Array.isArray(nativeBooks) ? nativeBooks : []).map((n) => Number(n)));
  // Bíblia protestante: nenhuma opção católica emprestada na lista.
  if (!(await isCatholicBibleForDeuterocanon(activeBible, nativeBooks))) return [];
  const candidates = await resolveOrderedSourceCandidates(activeBible ? activeBible.path : '');
  if (!candidates.length) return [];

  const availableDc = new Set();
  for (const cand of candidates) {
    if (cand.kind === 'module') {
      for (const id of cand.info.dcBooks || []) {
        if (DEUTEROCANON_IDS.includes(id)) availableDc.add(id);
      }
    } else if (cand.kind === 'builtin' && cand.data && cand.data.books) {
      for (const id of DEUTEROCANON_IDS) {
        if (cand.data.books[String(id)]) availableDc.add(id);
      }
    }
  }

  return DEUTEROCANON_IDS.filter((id) => availableDc.has(id) && !nativeSet.has(id));
}

/**
 * Retorna capítulos extras (livros DC ou Dn 13–14 / Et 11–16) que podem ser acrescentados.
 */
export async function getSupplementalChaptersForBook(activeBible, bookId, nativeChapters = []) {
  const prefs = store.getPrefs();
  if (prefs.showDeuterocanon === false) return [];

  const b = Number(bookId);
  const nativeSet = new Set((Array.isArray(nativeChapters) ? nativeChapters : []).map((n) => Number(n)));
  const isDcBook = isDeuterocanonicalBook(b);
  const extraChapters = getExtraDeuterocanonChapters(b);

  if (!isDcBook && !extraChapters.length) return [];
  if (!isDcBook && extraChapters.every((ch) => nativeSet.has(ch))) return [];
  // Capítulos extras de Daniel/Ester só em Bíblia católica. Livro
  // deuterocanônico já selecionado/aberto continua com os capítulos dele
  // (leitura explícita, ex.: Susana/Bel pela catena) — ele não entra na
  // lista de livros de Bíblia protestante (getSupplementalBooksForBible).
  if (!isDcBook && !(await isCatholicBibleForDeuterocanon(activeBible))) return [];

  const candidates = await resolveOrderedSourceCandidates(activeBible ? activeBible.path : '');
  if (!candidates.length) return [];

  const found = new Set();
  for (const cand of candidates) {
    if (cand.kind === 'module') {
      const hasThisBook = isDcBook
        ? (cand.info.dcBooks || []).includes(b)
        : ((b === 27 && cand.info.hasDanielExtra) || (b === 17 && cand.info.hasEstherExtra));
      if (!hasThisBook) continue;

      try {
        const res = await nativeBridge.queryModule(
          cand.info.path,
          'SELECT DISTINCT Chapter FROM Bible WHERE Book = ? ORDER BY Chapter ASC',
          [b]
        );
        const rows = Array.isArray(res && res.rows) ? res.rows : [];
        for (const r of rows) {
          const ch = Number(getRowField(r, 'chapter'));
          if (!Number.isFinite(ch) || ch <= 0 || nativeSet.has(ch)) continue;
          if (isDcBook || isDeuterocanonicalChapter(b, ch)) {
            found.add(ch);
          }
        }
      } catch (err) { /* segue */ }
    } else if (cand.kind === 'builtin') {
      const chs = getBuiltinChaptersForBook(cand.data, b);
      for (const ch of chs) {
        if (nativeSet.has(ch)) continue;
        if (isDcBook || isDeuterocanonicalChapter(b, ch)) {
          found.add(ch);
        }
      }
    }
    if (found.size > 0 && isDcBook) break;
  }

  return Array.from(found).sort((a, b2) => a - b2);
}

/**
 * Carrega um capítulo deuterocanônico completo (livro 67–73 ou Dn 13–14 / Et 11–16).
 */
export async function loadDeuterocanonChapterVerses(activeBible, bookId, chapter, options = {}) {
  const b = Number(bookId);
  const c = Number(chapter);
  const candidates = await resolveOrderedSourceCandidates(activeBible ? activeBible.path : '');

  for (const cand of candidates) {
    if (cand.kind === 'module') {
      try {
        const verses = await queryModuleChapterVerses(cand.info.path, b, c, options, cand.label);
        if (verses.length) return verses;
      } catch (err) { /* tenta próximo */ }
    } else if (cand.kind === 'builtin') {
      const verses = getBuiltinVerses(cand.data, b, c, cand.label);
      if (verses.length) return verses;
    }
  }

  return [];
}

/**
 * Marca versículos deuterocanônicos existentes no capítulo e, quando a Bíblia ativa
 * não possui os acréscimos de Daniel 3 (24–90) ou Ester 10 (4–13), mescla-os com cor diferente.
 */
export async function enrichChapterWithDeuterocanon(activeBible, bookId, chapter, baseVerses, options = {}) {
  const list = Array.isArray(baseVerses) ? baseVerses.slice() : [];
  const b = Number(bookId);
  const c = Number(chapter);
  const prefs = store.getPrefs();

  if (!list.length) {
    if (prefs.showDeuterocanon !== false && isDeuterocanonicalChapter(b, c)) {
      return loadDeuterocanonChapterVerses(activeBible, b, c, options);
    }
    return list;
  }

  const maxV = list.reduce((acc, v) => Math.max(acc, Number(v.verse) || 0), 0);
  for (const v of list) {
    if (isDeuterocanonicalVerse(b, c, v.verse, maxV)) {
      v.isDeuterocanonical = true;
    }
  }

  if (prefs.showDeuterocanon === false) return list;

  // Acréscimo emprestado dentro de Daniel 3 / Ester 10 só em Bíblia
  // católica; em protestante o capítulo fica como o módulo o traz.
  if ((b === 27 && c === 3 && maxV <= 33) || (b === 17 && c === 10 && maxV <= 3)) {
    if (!(await isCatholicBibleForDeuterocanon(activeBible))) return list;
  }

  // Daniel 3: se a Bíblia ativa não tem o Cântico dos Três Jovens (cap. <= 33 versos), mescla 3:24–90
  if (b === 27 && c === 3 && maxV <= 33) {
    const candidates = await resolveOrderedSourceCandidates(activeBible ? activeBible.path : '');
    for (const cand of candidates) {
      let extraAll = [];
      if (cand.kind === 'module' && cand.info.hasDaniel3Extra) {
        extraAll = await queryModuleChapterVerses(cand.info.path, 27, 3, options, cand.label).catch(() => []);
      } else if (cand.kind === 'builtin') {
        extraAll = getBuiltinVerses(cand.data, 27, 3, cand.label);
      }

      const dn3Extras = extraAll
        .filter((v) => v.verse >= 24 && v.verse <= 90)
        .map((v) => ({ ...v, isDeuterocanonical: true, isSupplemental: true }));

      if (dn3Extras.length) {
        const before24 = list.filter((v) => v.verse <= 23);
        const after23 = list.filter((v) => v.verse >= 24);
        return [...before24, ...dn3Extras, ...after23];
      }
    }
  }

  // Ester 10: se a Bíblia ativa só tem 3 versículos, acrescenta Et 10:4–13
  if (b === 17 && c === 10 && maxV <= 3) {
    const candidates = await resolveOrderedSourceCandidates(activeBible ? activeBible.path : '');
    for (const cand of candidates) {
      let extraAll = [];
      if (cand.kind === 'module' && cand.info.hasEsther10Extra) {
        extraAll = await queryModuleChapterVerses(cand.info.path, 17, 10, options, cand.label).catch(() => []);
      } else if (cand.kind === 'builtin') {
        extraAll = getBuiltinVerses(cand.data, 17, 10, cand.label);
      }

      const et10Extras = extraAll
        .filter((v) => v.verse >= 4)
        .map((v) => ({ ...v, isDeuterocanonical: true, isSupplemental: true }));

      if (et10Extras.length) {
        return [...list, ...et10Extras];
      }
    }
  }

  return list;
}

// FIM deuterocanon-service.js

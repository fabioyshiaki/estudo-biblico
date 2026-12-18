/**
 * Bancos do "ponto 5" (18/12/2026) como MÓDULOS EXTERNOS de dicionário
 * MySword (.dct.mybible) instalados no tablet — regra permanente do
 * Fabio: leveza no aplicativo, mínimo embutido; recurso de dados novo
 * vira módulo baixável que fica no aparelho, nada pesado no app/GitHub.
 *
 * - Aquifer_PT_ARC.dct.mybible: 6.130 verbetes (CC BY-SA 4.0), tabela
 *   Dictionary (Word/Data) para o Dicionário comum + AquiferVerbetes
 *   (JSON estruturado) para a aba do Estúdio Visual.
 * - ACAI_PT_ARC.dct.mybible: 1.493 entidades + referentes/falas
 *   (CC BY-SA 4.0), Dictionary + AcaiEntidades/AcaiComplementos/
 *   AcaiReferentes/AcaiFalas.
 * - Mandamentos613_PT_ARC.dct.mybible: 613 mandamentos (CC BY 4.0),
 *   Dictionary + Mandamentos613.
 *
 * Traduzidos offline pt-BR no padrão ARC; sem tradução em tempo de
 * execução. Sem o módulo instalado, erro honesto em pt-BR dizendo qual
 * arquivo falta e onde colocar — nunca tela vazia nem erro cru.
 * Códigos de referência: BBCCCVVV (livro 01–66 na ordem da ARC;
 * versículo 000 = título de Salmo; >66 deuterocanônicos, só leitura).
 */

import { getBookAbbr, getBookName } from '../core/canon.js';
import { nativeBridge } from '../bridge/native-bridge.js';

export const PONTO5_MODULE_FOLDER = '/storage/emulated/0/mysword/dictionaries/';

const MODULE_SPECS = {
  aquifer: { fileName: 'Aquifer_PT_ARC.dct.mybible', abbr: 'AquiferPT', rotulo: 'o Dicionário Aquifer' },
  acai: { fileName: 'ACAI_PT_ARC.dct.mybible', abbr: 'ACAIPT', rotulo: 'o módulo ACAI (entidades, referentes e falas)' },
  mandamentos: { fileName: 'Mandamentos613_PT_ARC.dct.mybible', abbr: 'M613PT', rotulo: 'o módulo dos 613 Mandamentos' }
};

function lazyLoader(loadFn) {
  let cached = null;
  let promise = null;
  return function load() {
    if (cached) return Promise.resolve(cached);
    if (promise) return promise;
    promise = loadFn()
      .then((value) => { cached = value; return value; })
      .catch((err) => { promise = null; throw err; });
    return promise;
  };
}

/** Chave de busca sem acento/caixa, para busca em português. */
export function ponto5SearchKey(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** "BBCCCVVV" -> { book, chapter, verse } (verse 0 = título de Salmo). */
export function parsePonto5Code(code) {
  const m = /^(\d{2})(\d{3})(\d{3})$/.exec(String(code || '').trim());
  if (!m) return null;
  return { book: Number(m[1]), chapter: Number(m[2]), verse: Number(m[3]) };
}

export function ponto5Code(book, chapter, verse) {
  return `${String(book).padStart(2, '0')}${String(chapter).padStart(3, '0')}${String(verse).padStart(3, '0')}`;
}

const DEUTERO_LABELS = {
  68: 'Tobias', 69: 'Judite', 70: 'Ester grego', 71: 'Sabedoria',
  72: 'Eclesiástico', 73: 'Baruque', 77: 'Bel e o Dragão',
  78: '1 Macabeus', 79: '2 Macabeus', 80: '3 Macabeus',
  82: '1 Esdras', 83: '2 Esdras'
};

/** Rótulo pt-BR de um código BBCCCVVV ("Gn 1:1", "Sl 51 (título)"). */
export function ponto5RefLabel(code) {
  const parsed = parsePonto5Code(code);
  if (!parsed) return String(code || '');
  const abbr = parsed.book >= 1 && parsed.book <= 66
    ? getBookAbbr(parsed.book)
    : (DEUTERO_LABELS[parsed.book] || `Livro ${parsed.book}`);
  if (!parsed.verse) return `${abbr} ${parsed.chapter} (título)`;
  return `${abbr} ${parsed.chapter}:${parsed.verse}`;
}

export function ponto5BookName(book) {
  if (book >= 1 && book <= 66) return getBookName(book);
  return DEUTERO_LABELS[book] || `Livro ${book}`;
}

/** Intervalo "BBCCCVVV-BBCCCVVV" -> { start, end } ou null. */
export function parsePonto5Range(text) {
  const m = /^(\d{8})(?:-(\d{8}))?$/.exec(String(text || '').trim());
  if (!m) return null;
  return { start: m[1], end: m[2] || '' };
}

// ---------------------------------------------------------------------
// Leitura dos módulos instalados no tablet
// ---------------------------------------------------------------------

function rowField(row, name) {
  if (!row || typeof row !== 'object') return '';
  if (row[name] !== undefined) return row[name];
  const key = Object.keys(row).find((k) => k.toLowerCase() === name.toLowerCase());
  return key ? row[key] : '';
}

async function findModulePath(spec) {
  if (!nativeBridge.isNative || !nativeBridge.isNative()) {
    throw new Error(`Para usar ${spec.rotulo}, instale o módulo ${spec.fileName} no tablet, na pasta ${PONTO5_MODULE_FOLDER} (a mesma dos seus outros dicionários MySword), e toque em "Tentar de novo".`);
  }
  let modules = [];
  try {
    const res = await nativeBridge.listModules();
    modules = res && Array.isArray(res.modules) ? res.modules : [];
  } catch (err) { modules = []; }
  const hit = modules.find((m) => {
    const path = String((m && m.path) || '');
    const file = String((m && m.fileName) || path.split('/').pop() || '');
    const abbr = String((m && (m.abbr || m.abbreviation)) || '');
    return file.toLowerCase() === spec.fileName.toLowerCase()
      || abbr.toLowerCase() === spec.abbr.toLowerCase();
  });
  if (!hit || !hit.path) {
    throw new Error(`Falta o módulo ${spec.fileName} no tablet. Baixe o arquivo na conversa, coloque em ${PONTO5_MODULE_FOLDER} (a mesma pasta dos seus outros dicionários MySword), atualize as fontes em Configurações e toque em "Tentar de novo".`);
  }
  return hit.path;
}

async function queryAllJson(path, table, orderBy = '') {
  const out = [];
  const PAGE = 1000;
  for (let offset = 0; ; offset += PAGE) {
    const res = await nativeBridge.queryModule(
      path,
      `SELECT dados FROM ${table}${orderBy ? ` ORDER BY ${orderBy}` : ''} LIMIT ${PAGE} OFFSET ${offset}`,
      []
    );
    const rows = res && Array.isArray(res.rows) ? res.rows : [];
    rows.forEach((row) => {
      try { out.push(JSON.parse(String(rowField(row, 'dados') || 'null'))); } catch (err) { /* linha inválida ignorada */ }
    });
    if (rows.length < PAGE) break;
  }
  return out.filter(Boolean);
}

async function readMeta(path) {
  try {
    const res = await nativeBridge.queryModule(path, "SELECT valor FROM Ponto5Meta WHERE chave = 'meta' LIMIT 1", []);
    const rows = res && Array.isArray(res.rows) ? res.rows : [];
    return rows.length ? JSON.parse(String(rowField(rows[0], 'valor') || '{}')) : {};
  } catch (err) { return {}; }
}

// ---------------------------------------------------------------------
// Aquifer
// ---------------------------------------------------------------------

export const loadAquifer = lazyLoader(async () => {
  const path = await findModulePath(MODULE_SPECS.aquifer);
  const [meta, verbetes] = await Promise.all([
    readMeta(path),
    queryAllJson(path, 'AquiferVerbetes')
  ]);
  if (!verbetes.length) {
    throw new Error('O módulo Aquifer_PT_ARC.dct.mybible está instalado, mas veio sem verbetes. Baixe o arquivo de novo na conversa e substitua o da pasta de dicionários.');
  }
  const byId = new Map();
  verbetes.forEach((v) => {
    byId.set(Number(v.id), v);
    v._tituloKey = ponto5SearchKey(v.titulo);
    v._textoKey = ponto5SearchKey(String(v.texto || '').slice(0, 4000));
  });
  verbetes.sort((a, b) => String(a.titulo).localeCompare(String(b.titulo), 'pt-BR'));
  return { meta, verbetes, byId };
});

// ---------------------------------------------------------------------
// ACAI
// ---------------------------------------------------------------------

const loadAcaiComplementos = lazyLoader(async () => {
  const path = await findModulePath(MODULE_SPECS.acai);
  const [meta, complementos] = await Promise.all([
    readMeta(path),
    queryAllJson(path, 'AcaiComplementos')
  ]);
  return { path, meta, complementos };
});

export const loadAcaiEntidades = lazyLoader(async () => {
  const base = await loadAcaiComplementos();
  const entidades = await queryAllJson(base.path, 'AcaiEntidades');
  if (!entidades.length) {
    throw new Error('O módulo ACAI_PT_ARC.dct.mybible está instalado, mas veio sem entidades. Baixe o arquivo de novo na conversa e substitua o da pasta de dicionários.');
  }
  const byId = new Map();
  entidades.forEach((e) => {
    byId.set(e.id, e);
    e._nomeKey = ponto5SearchKey(`${e.nome || ''} ${(e.tambem_chamado || []).join(' ')}`);
    e._buscaKey = ponto5SearchKey(`${e.nome || ''} ${e.subtipo || ''} ${e.descricao || ''}`);
  });
  entidades.sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
  base.complementos.forEach((c) => { if (!byId.has(c.id)) byId.set(c.id, c); });
  return { meta: base.meta, entidades, complementos: base.complementos, byId };
});

export const loadAcaiVersiculos = lazyLoader(async () => {
  const base = await loadAcaiComplementos();
  const [refRows, falas] = await Promise.all([
    (async () => {
      const out = [];
      const PAGE = 1000;
      for (let offset = 0; ; offset += PAGE) {
        const res = await nativeBridge.queryModule(
          base.path,
          `SELECT codigo, dados FROM AcaiReferentes LIMIT ${PAGE} OFFSET ${offset}`,
          []
        );
        const rows = res && Array.isArray(res.rows) ? res.rows : [];
        rows.forEach((row) => {
          try { out.push([String(rowField(row, 'codigo')), JSON.parse(String(rowField(row, 'dados') || 'null'))]); } catch (err) { /* ignora */ }
        });
        if (rows.length < PAGE) break;
      }
      return out;
    })(),
    queryAllJson(base.path, 'AcaiFalas')
  ]);
  const referentes = new Map(refRows.filter(([, v]) => v));
  if (!referentes.size && !falas.length) {
    throw new Error('O módulo ACAI_PT_ARC.dct.mybible está instalado, mas veio sem referentes e falas. Baixe o arquivo de novo na conversa e substitua o da pasta de dicionários.');
  }
  const falasPorVersiculo = new Map();
  falas.forEach((fala) => {
    const de = parsePonto5Code(fala.de);
    const ate = parsePonto5Code(fala.ate) || de;
    if (!de) return;
    const push = (code) => {
      if (!falasPorVersiculo.has(code)) falasPorVersiculo.set(code, []);
      falasPorVersiculo.get(code).push(fala);
    };
    if (!ate || ate.book !== de.book || ate.chapter !== de.chapter || ate.verse < de.verse) {
      push(fala.de);
      return;
    }
    for (let v = de.verse; v <= ate.verse && v - de.verse < 200; v += 1) {
      push(ponto5Code(de.book, de.chapter, v));
    }
  });
  const nomes = new Map();
  base.complementos.forEach((c) => nomes.set(c.id, c));
  return {
    meta: base.meta,
    complementos: base.complementos,
    referentes,
    falas,
    falasPorVersiculo,
    nomes
  };
});

/** Referentes e falas de um versículo (código BBCCCVVV), ou null. */
export function acaiDadosDoVersiculo(banco, code) {
  if (!banco) return null;
  const refs = banco.referentes.get(code) || null;
  const falas = banco.falasPorVersiculo.get(code) || [];
  if (!refs && !falas.length) return null;
  return {
    pronominais: (refs && Array.isArray(refs.pronominais)) ? refs.pronominais : [],
    sujeitos: (refs && Array.isArray(refs.sujeitos)) ? refs.sujeitos : [],
    falas
  };
}

// ---------------------------------------------------------------------
// 613 Mandamentos
// ---------------------------------------------------------------------

export const loadMandamentos = lazyLoader(async () => {
  const path = await findModulePath(MODULE_SPECS.mandamentos);
  const [meta, mandamentos] = await Promise.all([
    readMeta(path),
    queryAllJson(path, 'Mandamentos613', 'n ASC')
  ]);
  if (!mandamentos.length) {
    throw new Error('O módulo Mandamentos613_PT_ARC.dct.mybible está instalado, mas veio sem mandamentos. Baixe o arquivo de novo na conversa e substitua o da pasta de dicionários.');
  }
  mandamentos.forEach((m) => {
    m._buscaKey = ponto5SearchKey(
      `${m.n} ${m.conceito || ''} ${m.ref || ''} ${m.livro || ''} ${m.categoriaTematica || ''} `
      + `${(m.mishnehTorah && m.mishnehTorah.livro) || ''} ${(m.mishnehTorah && m.mishnehTorah.categoria) || ''} `
      + `${m.parasha || ''} ${m.textoARC || ''}`
    );
  });
  return { meta, mandamentos };
});

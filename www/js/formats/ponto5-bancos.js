/**
 * Bancos locais do "ponto 5" (18/12/2026), embutidos em www/data/ e
 * traduzidos offline para pt-BR no padrão ARC — sem tradução em tempo
 * de execução deste conteúdo, nunca:
 *
 * - Dicionário Aquifer (Aquifer Open Bible Dictionary, CC BY-SA 4.0):
 *   6.130 verbetes em aquifer-ptbr-parte-01..17.json (partes de até
 *   ~700 KB só para o envio ao repositório; o conteúdo é o banco
 *   inteiro, remontado na leitura).
 * - ACAI seletivo (CC BY-SA 4.0): 1.493 entidades novas
 *   (fauna/flora/realia/deidades/termos-chave) em
 *   acai-entidades-parte-01..06.json; referentes pronominais/de sujeito
 *   de 19.315 versículos em acai-referentes-parte-01..06.json; 7.803
 *   falas atribuídas em acai-falas-parte-01..08.json; meta +
 *   1.306 complementos (pessoas/lugares/grupos só nome+tipo, marcados
 *   complemento — sem duplicar Theographic/OpenBible) em
 *   acai-meta-complementos.json.
 * - 613 Mandamentos (BibleData, CC BY 4.0): mandamentos-613-ptbr.json,
 *   texto da ARC exato na referência citada.
 *
 * Carregamento preguiçoso: cada banco só é lido quando o recurso abre
 * (a seção ACAI de Frase e Discurso lê só referentes+falas+meta, sem
 * as entidades). Falha de leitura rejeita com erro em pt-BR e limpa a
 * promessa em cache, para o botão "Tentar de novo" reler de verdade.
 * Códigos de referência: BBCCCVVV (livro 01–66 na ordem da ARC;
 * versículo 000 = título de Salmo). Livros >66 (deuterocanônicos do
 * Aquifer) não têm texto ARC: a interface mostra a referência sem
 * abrir a Bíblia.
 */

import { getBookAbbr, getBookName } from '../core/canon.js';

const AQUIFER_PARTS = Array.from({ length: 17 }, (_, i) => i + 1)
  .map((n) => `aquifer-ptbr-parte-${String(n).padStart(2, '0')}.json`);
const ACAI_ENTIDADES_PARTS = Array.from({ length: 6 }, (_, i) => i + 1)
  .map((n) => `acai-entidades-parte-${String(n).padStart(2, '0')}.json`);
const ACAI_REFERENTES_PARTS = Array.from({ length: 6 }, (_, i) => i + 1)
  .map((n) => `acai-referentes-parte-${String(n).padStart(2, '0')}.json`);
const ACAI_FALAS_PARTS = Array.from({ length: 8 }, (_, i) => i + 1)
  .map((n) => `acai-falas-parte-${String(n).padStart(2, '0')}.json`);

async function fetchDataJson(fileName, rotulo) {
  const urls = [`./data/${fileName}`, `data/${fileName}`, `./assets/data/${fileName}`];
  for (const url of urls) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      return await res.json();
    } catch (err) { /* tenta o próximo caminho */ }
  }
  throw new Error(`Não foi possível ler ${rotulo} que vem no aplicativo (arquivo ${fileName}). Toque em "Tentar de novo"; se continuar, reinstale o aplicativo para restaurar o arquivo.`);
}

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
// Aquifer
// ---------------------------------------------------------------------

export const loadAquifer = lazyLoader(async () => {
  const parts = await Promise.all(
    AQUIFER_PARTS.map((f) => fetchDataJson(f, 'o Dicionário Aquifer traduzido (padrão ARC)'))
  );
  const verbetes = [];
  let meta = {};
  parts.forEach((part) => {
    if (part && part.meta && part.meta.titulo) meta = part.meta;
    (part && Array.isArray(part.verbetes) ? part.verbetes : []).forEach((v) => verbetes.push(v));
  });
  if (!verbetes.length) {
    throw new Error('O Dicionário Aquifer embutido veio vazio. Toque em "Tentar de novo"; se continuar, reinstale o aplicativo para restaurar o arquivo.');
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

export const loadAcaiMeta = lazyLoader(async () => {
  const json = await fetchDataJson('acai-meta-complementos.json', 'o banco ACAI traduzido (padrão ARC)');
  return {
    meta: (json && json.meta) || {},
    complementos: (json && Array.isArray(json.complementos)) ? json.complementos : []
  };
});

export const loadAcaiEntidades = lazyLoader(async () => {
  const [metaPart, ...parts] = await Promise.all([
    loadAcaiMeta(),
    ...ACAI_ENTIDADES_PARTS.map((f) => fetchDataJson(f, 'as entidades do ACAI traduzidas (padrão ARC)'))
  ]);
  const entidades = [];
  parts.forEach((part) => {
    (part && Array.isArray(part.entidades) ? part.entidades : []).forEach((e) => entidades.push(e));
  });
  if (!entidades.length) {
    throw new Error('O banco de entidades do ACAI embutido veio vazio. Toque em "Tentar de novo"; se continuar, reinstale o aplicativo para restaurar o arquivo.');
  }
  const byId = new Map();
  entidades.forEach((e) => {
    byId.set(e.id, e);
    e._nomeKey = ponto5SearchKey(`${e.nome || ''} ${(e.tambem_chamado || []).join(' ')}`);
    e._buscaKey = ponto5SearchKey(`${e.nome || ''} ${e.subtipo || ''} ${e.descricao || ''}`);
  });
  entidades.sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
  metaPart.complementos.forEach((c) => { if (!byId.has(c.id)) byId.set(c.id, c); });
  return { meta: metaPart.meta, entidades, complementos: metaPart.complementos, byId };
});

/**
 * Referentes + falas por versículo (sem as entidades completas: nomes
 * vêm das entidades quando já carregadas, senão dos complementos; para
 * entidade completa ainda não lida, o nome é resolvido sob demanda
 * pela interface chamando loadAcaiEntidades).
 */
export const loadAcaiVersiculos = lazyLoader(async () => {
  const [metaPart, refParts, falaParts] = await Promise.all([
    loadAcaiMeta(),
    Promise.all(ACAI_REFERENTES_PARTS.map((f) => fetchDataJson(f, 'os referentes do ACAI traduzidos (padrão ARC)'))),
    Promise.all(ACAI_FALAS_PARTS.map((f) => fetchDataJson(f, 'as falas do ACAI traduzidas (padrão ARC)')))
  ]);
  const referentes = new Map();
  refParts.forEach((part) => {
    (part && Array.isArray(part.referentes) ? part.referentes : []).forEach(([code, valor]) => {
      referentes.set(code, valor);
    });
  });
  const falas = [];
  falaParts.forEach((part) => {
    (part && Array.isArray(part.falas) ? part.falas : []).forEach((f) => falas.push(f));
  });
  if (!referentes.size && !falas.length) {
    throw new Error('O banco de referentes e falas do ACAI embutido veio vazio. Toque em "Tentar de novo"; se continuar, reinstale o aplicativo para restaurar o arquivo.');
  }
  // Índice de falas por versículo coberto (de..ate, mesmo livro).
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
  metaPart.complementos.forEach((c) => nomes.set(c.id, c));
  return {
    meta: metaPart.meta,
    complementos: metaPart.complementos,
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
  const json = await fetchDataJson('mandamentos-613-ptbr.json', 'o banco dos 613 Mandamentos traduzido (padrão ARC)');
  const mandamentos = (json && Array.isArray(json.mandamentos)) ? json.mandamentos : [];
  if (!mandamentos.length) {
    throw new Error('O banco dos 613 Mandamentos embutido veio vazio. Toque em "Tentar de novo"; se continuar, reinstale o aplicativo para restaurar o arquivo.');
  }
  mandamentos.forEach((m) => {
    m._buscaKey = ponto5SearchKey(
      `${m.n} ${m.conceito || ''} ${m.ref || ''} ${m.livro || ''} ${m.categoriaTematica || ''} `
      + `${(m.mishnehTorah && m.mishnehTorah.livro) || ''} ${(m.mishnehTorah && m.mishnehTorah.categoria) || ''} `
      + `${m.parasha || ''} ${m.textoARC || ''}`
    );
  });
  return { meta: (json && json.meta) || {}, mandamentos };
});

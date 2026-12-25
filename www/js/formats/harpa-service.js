/**
 * Harpa Cristã — serviço de dados (pedido do Fabio, 19/12/2026).
 * Só Letra e Cifras: as partituras foram removidas por ordem do
 * Fabio em 19/12/2026 às 21:26 ("remover as partituras dessa
 * aplicação, deixar letras e cifras, e limpar rastros") — não
 * reintroduzir partitura nem criar/tocar música sem ele pedir.
 * Fontes, todas no aparelho dele (nada embutido no aplicativo):
 * 1. Módulo `HarpaCrista.ebapp` (Aplicações): letra dos hinos 1–640,
 *    gerado dos arquivos que o Fabio enviou para uso dele. O
 *    conteúdo NÃO vai para o GitHub; no repositório ficam só este
 *    código e o manifesto sem letra.
 * 2. Cifras: arquivo `HARPACRISTA-cifrada.bok.mybible` na pasta
 *    `books` do MySword que o aplicativo já acessa como fonte. Lido
 *    somente leitura (tabela `journal`, como todo .bok); a imagem do
 *    hino cifrado vem referenciada no HTML (`<img src='1.jpg'/>`) e
 *    fica como blob na tabela `data` — quem resolve é o
 *    `resolveDictionaryImageUrl` (media-cache.js), com variantes do
 *    nome/número e blob binário, base64 ou hex. Ausente, a tela diz
 *    onde colocar — nunca inventa cifra.
 * 3. Áudio local (pedido do Fabio em 20/12/2026 às 07:25): um
 *    arquivo por hino na pasta do cartão indicada por ele
 *    (`HARPA_AUDIO_FOLDER`), nome começando pelo número e pelo nome
 *    do hino. Só leitura, tocado do próprio arquivo — nenhum áudio
 *    é copiado nem embutido no aplicativo. Pasta/arquivo ausente
 *    degrada só o player, com aviso em pt-BR; a Letra abre igual.
 */

import { loadEbAppJson, ebappMissingMessage } from './ebapp.js';
import { nativeBridge } from '../bridge/native-bridge.js';
import { formatMySwordDictionaryData } from './mysword-dictionary.js';

export const HARPA_EBAPP_ID = 'harpa-crista';
export const HARPA_CIFRADA_FILE = 'HARPACRISTA-cifrada.bok.mybible';
export const HARPA_CIFRADA_FOLDER = '/storage/emulated/0/mysword/books/';
// Pasta dos áudios dos 640 hinos: caminho RELATIVO às raízes reais
// de cada aparelho (o caminho absoluto que o Fabio passou em
// 20/12/2026 era o cartão do tablet; no celular esse cartão não
// existe e sondar o caminho dele virava ERROR no log, 25/12/2026).
// Cada aparelho procura nas próprias raízes; a pasta escolhida
// neste aparelho fica guardada só nele (fora da sincronização).
export const HARPA_AUDIO_RELATIVE_FOLDER = 'gospel/audio/640 hinos Harpa Cristã local';
export const HARPA_AUDIO_FOLDER = HARPA_AUDIO_RELATIVE_FOLDER;

let indiceCache = null;
let buscaCache = null;
// Cache da letra com teto LRU: o despejado é relido do módulo
// quando pedido de novo.
const letraCache = new Map();
const LETRA_CACHE_MAX = 60;

function lruGet(cache, key) {
  if (!cache.has(key)) return undefined;
  const value = cache.get(key);
  cache.delete(key);
  cache.set(key, value);
  return value;
}

function lruSet(cache, key, value, max) {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, value);
  while (cache.size > max) cache.delete(cache.keys().next().value);
}

/** Limpa os caches da Harpa (botão "Tentar de novo" da tela). */
export function clearHarpaServiceCaches() {
  indiceCache = null;
  buscaCache = null;
  letraCache.clear();
  cifradaDiagCache = null;
  cifradaDiagAt = 0;
  audioListCache = null;
  audioFolderCache = '';
}

export function harpaMissingMessage() {
  return ebappMissingMessage(HARPA_EBAPP_ID);
}

function pad3(n) {
  return String(Number(n) || 0).padStart(3, '0');
}

/** Índice dos hinos 1–640: número, título, primeira linha. */
export async function loadHarpaIndice() {
  if (indiceCache) return indiceCache;
  const data = await loadEbAppJson(HARPA_EBAPP_ID, 'indice');
  const hinos = Array.isArray(data && data.hinos) ? data.hinos : [];
  indiceCache = {
    hinos,
    cobertura: (data && data.cobertura) || null
  };
  return indiceCache;
}


/* ------------------------------------------------------------------ */
/* Coros: normalização dos blocos da letra                              */
/* ------------------------------------------------------------------ */

// No arquivo original do Fabio (HARPA_CRISTA_710.bok) o coro vem
// marcado — corrida em CAIXA ALTA ou marcador "Coro N" — depois da
// estrofe, e a assinatura do autor são iniciais no fim, solta ou
// colada na última linha cantada, com ou sem ponto final
// ("P.L.M.", "L.F", "K.", "J.Car", "***"). A geração antiga do
// módulo assumiu "estrofe = 4 linhas, resto até a 2.ª = coro", o
// que errou em quatro padrões (relatos do Fabio em 19/12/2026,
// hinos 333/345/338 às 21:25 e 335 às 22:17; varredura nos 640):
//  - coro inventado da segunda metade da estrofe (79 hinos: a
//    estrofe tem 6–10 linhas, não 4);
//  - assinatura sozinha virando "Coro" (7 hinos: 195, 233, 257,
//    269, 320, 335, 482) e fecho de estrofe virando coro
//    ("Amém." no 185, "bem\"." no 455);
//  - coro engolindo as estrofes numeradas seguintes (9 hinos:
//    85, 137, 139, 145, 156, 196, 294, 420, 506), inclusive nas
//    variantes "2Por...", "20 que..." (= "2 O que...") e número
//    sozinho numa linha;
//  - assinatura em variante ("P.L.M", "F.V", "E.K. e E.C.") presa
//    no fim da estrofe ou colada na última linha cantada.
// O módulo regenerado (v1.2) já vem repartido pelo gerador; esta
// normalização corrige também o módulo antigo já no tablet, sem
// inventar nem reordenar linhas: só reparte onde o original
// marca (número, caixa alta, assinatura, marcador "Coro N") e
// devolve à estrofe o "coro" que completa o tamanho típico das
// estrofes seguintes do mesmo hino.
const HARPA_SIG_CORE = String.raw`(?:[A-ZÀ-Úl][a-zà-ú]{0,2}\.\s*){0,3}[A-ZÀ-Ú][a-zà-ú]{0,2}\.?`;
const HARPA_ASSINATURA_RE = new RegExp(
  String.raw`^(?:\*{3}|···|${HARPA_SIG_CORE}(?:\s*(?:e|/)\s*${HARPA_SIG_CORE})*)[.,]?\s*\.?$`);
const HARPA_ASSINATURA_SUFIXO_RE = new RegExp(
  String.raw`^(.+?)\s+(\*{3}|···|(?:[A-ZÀ-Ú][a-zà-ú]?\.\s*){1,3}[A-ZÀ-Ú][a-zà-ú]{0,2}\.?(?:\s*(?:e|/)\s*(?:[A-ZÀ-Ú][a-zà-ú]?\.\s*){1,3}[A-ZÀ-Ú][a-zà-ú]{0,2}\.?)*)$`);
const HARPA_CORO_MARCADOR_RE = /^coro\s*\d*\s*[:.-]?$/i;

function harpaEhAssinatura(linha) {
  const t = String(linha || '').trim();
  if (!t || t.length > 20) return false;
  if (t === '***' || t === '···') return true;
  if (!t.includes('.')) return false;
  return HARPA_ASSINATURA_RE.test(t);
}

function harpaSepararAssinaturaSufixo(linha) {
  const m = HARPA_ASSINATURA_SUFIXO_RE.exec(String(linha || '').trim());
  if (!m) return null;
  const letra = m[1].trim();
  const assinatura = m[2].trim();
  if (assinatura.length > 16 || letra.length < 8) return null;
  if (assinatura !== '***' && assinatura !== '···' && !harpaEhAssinatura(assinatura)) return null;
  return [letra, assinatura];
}

function harpaLinhaCaixaAlta(linha) {
  const letras = String(linha || '').replace(/[^A-Za-zÀ-Úà-ú]/g, '');
  if (letras.length < 4 || harpaEhAssinatura(linha)) return false;
  const altas = letras.replace(/[^A-ZÀ-Ú]/g, '').length;
  return altas / letras.length > 0.85;
}

// Número da estrofe se a linha abre estrofe numerada, senão 0.
// Variantes do original: "2. ...", "2 ...", "2Por...", "2A ...",
// número sozinho, "20 que..." (= "2 O que...").
function harpaNumeroEstrofe(linha, esperado) {
  const t = String(linha || '').trim();
  if (/^\d{1,2}$/.test(t)) {
    const n = Number(t);
    return n >= 1 && n <= 12 ? n : 0;
  }
  if (esperado === 2 && /^20\s+[a-zà-ú]/.test(t)) return 2;
  let m = /^(\d{1,2})\s*[.)]\s*\S/.exec(t);
  if (m) {
    const n = Number(m[1]);
    return n >= 1 && n <= 12 ? n : 0;
  }
  m = /^(\d)\s+(?=[A-ZÀ-Ú"“])/.exec(t);
  if (m) return Number(m[1]);
  m = /^(\d)\s+\S/.exec(t);
  if (m && Number(m[1]) === esperado) return esperado;
  m = /^(\d)(?=[A-ZÀ-Ú])/.exec(t);
  if (m && Number(m[1]) === esperado) return esperado;
  return 0;
}

export function normalizeHarpaBlocos(blocos) {
  const entrada = Array.isArray(blocos) ? blocos : [];
  // 1) assinatura: bloco só dela, última linha do bloco ou sufixo
  //    da última linha do hino viram bloco "assinatura" no fim.
  let assinatura = null;
  const semAssinatura = [];
  entrada.forEach((bloco, idx) => {
    let linhas = (Array.isArray(bloco && bloco.linhas) ? bloco.linhas : [])
      .map((l) => String(l || '')).filter((l) => l.trim());
    if (!linhas.length) return;
    const ultimo = idx === entrada.length - 1;
    if (linhas.length === 1 && harpaEhAssinatura(linhas[0])) {
      assinatura = linhas[0].trim();
      return;
    }
    if (harpaEhAssinatura(linhas[linhas.length - 1])) {
      assinatura = linhas[linhas.length - 1].trim();
      linhas = linhas.slice(0, -1);
    } else if (ultimo) {
      const split = harpaSepararAssinaturaSufixo(linhas[linhas.length - 1]);
      if (split) {
        linhas = linhas.slice(0, -1).concat(split[0]);
        assinatura = split[1];
      }
    }
    if (linhas.length) semAssinatura.push({ tipo: (bloco && bloco.tipo) || 'estrofe', linhas });
  });

  // 2) tamanho típico da estrofe: mediana das estrofes numeradas
  //    a partir da 2.ª (a 1.ª pode vir com o coro colado).
  const tamanhos = [];
  let esperado = 1;
  semAssinatura.forEach((bloco) => {
    if (bloco.tipo !== 'estrofe') return;
    const n = harpaNumeroEstrofe(bloco.linhas[0], esperado);
    if (n) {
      esperado = n + 1;
      if (n >= 2) tamanhos.push(bloco.linhas.length);
    }
  });
  tamanhos.sort((a, b) => a - b);
  const tipico = tamanhos.length
    ? tamanhos[Math.floor((tamanhos.length - 1) / 2)] : null;

  // 3) repartir: estrofe numerada dentro de coro volta a ser
  //    estrofe; "coro" que só completa a estrofe anterior até o
  //    tamanho típico volta para ela; prefixo em caixa mista de
  //    coro em caixa alta é o fim da estrofe anterior.
  const saida = [];
  const empurrar = (tipo, linhas, juntarAnterior = false) => {
    const limpas = (linhas || []).filter((l) => String(l || '').trim());
    if (!limpas.length) return;
    const anterior = saida[saida.length - 1];
    if ((juntarAnterior || tipo === 'coro') && anterior && anterior.tipo === tipo) {
      anterior.linhas.push(...limpas);
    } else {
      saida.push({ tipo, linhas: limpas.slice() });
    }
  };
  esperado = 1;
  semAssinatura.forEach((bloco) => {
    if (bloco.tipo !== 'coro') {
      // estrofes numeradas engolidas num bloco só voltam a separar
      const partes = [];
      let atual = [];
      partes.push(atual);
      bloco.linhas.forEach((linha, i) => {
        const n = harpaNumeroEstrofe(linha, esperado);
        if (n && (i > 0 || atual.length)) {
          atual = [];
          partes.push(atual);
        }
        if (n) esperado = n + 1;
        atual.push(linha);
      });
      partes.filter((p) => p.length).forEach((parte) => {
        // coro em caixa alta engolido pela estrofe curta (49, 498)
        const corte = parte.findIndex((l, i) => i > 0
          && harpaLinhaCaixaAlta(l)
          && parte.slice(i).length >= 2
          && parte.slice(i).every((x) => harpaLinhaCaixaAlta(x)));
        if (corte > 0 && !saida.some((b) => b.tipo === 'coro')) {
          empurrar('estrofe', parte.slice(0, corte));
          empurrar('coro', parte.slice(corte));
        } else {
          empurrar('estrofe', parte);
        }
      });
      return;
    }
    // coro: separar estrofes numeradas engolidas
    const partes = [];
    let atual = { tipo: 'coro', linhas: [] };
    partes.push(atual);
    bloco.linhas.forEach((linha) => {
      if (HARPA_CORO_MARCADOR_RE.test(linha.trim())) {
        atual = { tipo: 'coro', linhas: [] };
        partes.push(atual);
        return;
      }
      const n = harpaNumeroEstrofe(linha, esperado);
      if (n && n >= 2) {
        atual = { tipo: 'estrofe', linhas: [] };
        partes.push(atual);
        esperado = n + 1;
      }
      atual.linhas.push(linha);
    });
    partes.filter((p) => p.linhas.length).forEach((parte) => {
      if (parte.tipo !== 'coro') {
        empurrar('estrofe', parte.linhas);
        return;
      }
      const anterior = saida[saida.length - 1];
      const completaEstrofe = anterior && anterior.tipo === 'estrofe'
        && tipico !== null
        && anterior.linhas.length + parte.linhas.length === tipico;
      const fechoDeEstrofe = parte.linhas.length === 1
        && (/^amém\.?$/i.test(parte.linhas[0].trim())
          || /^[a-zà-ú]/.test(parte.linhas[0].trim()));
      if (completaEstrofe || (fechoDeEstrofe && anterior && anterior.tipo === 'estrofe')) {
        empurrar('estrofe', parte.linhas, true);
        return;
      }
      // prefixo em caixa mista antes da corrida em caixa alta é o
      // fim da estrofe anterior, se completa o tamanho típico
      const corte = parte.linhas.findIndex((l, i) => i > 0
        && harpaLinhaCaixaAlta(l)
        && parte.linhas.slice(0, i).every((x) => !harpaLinhaCaixaAlta(x))
        && parte.linhas.slice(i).filter((x) => harpaLinhaCaixaAlta(x)).length >= 2);
      if (corte > 0 && anterior && anterior.tipo === 'estrofe'
        && tipico !== null
        && anterior.linhas.length + corte === tipico
        && !parte.linhas.slice(0, corte).some((l) => anterior.linhas
          .some((a) => a.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()
            === l.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()))) {
        empurrar('estrofe', parte.linhas.slice(0, corte), true);
        empurrar('coro', parte.linhas.slice(corte));
        return;
      }
      empurrar('coro', parte.linhas);
    });
  });
  if (assinatura) saida.push({ tipo: 'assinatura', linhas: [assinatura] });
  return saida;
}

export async function loadHarpaLetra(numero) {
  const n = Number(numero) || 0;
  const cachedLetra = lruGet(letraCache, n);
  if (cachedLetra !== undefined) return cachedLetra;
  const data = await loadEbAppJson(HARPA_EBAPP_ID, `letra-${pad3(n)}`);
  if (data && Array.isArray(data.blocos)) {
    data.blocos = normalizeHarpaBlocos(data.blocos);
  }
  lruSet(letraCache, n, data, LETRA_CACHE_MAX);
  return data;
}


function foldText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Busca por número, título ou trecho da letra. O trecho usa a chave
 * `busca` do módulo (texto dobrado sem acento), carregada uma vez.
 */
export async function searchHarpaHinos(query) {
  const { hinos } = await loadHarpaIndice();
  const q = foldText(query).trim();
  if (!q) return hinos;
  const num = /^\d{1,3}$/.test(q) ? Number(q) : 0;
  let textos = null;
  if (!num) {
    if (!buscaCache) {
      const data = await loadEbAppJson(HARPA_EBAPP_ID, 'busca').catch(() => null);
      buscaCache = (data && data.textos) || {};
    }
    textos = buscaCache;
  }
  const terms = q.split(/\s+/).filter(Boolean);
  return hinos.filter((h) => {
    if (num) return h.n === num || String(h.n).startsWith(q);
    const title = foldText(h.titulo);
    if (terms.every((t) => title.includes(t))) return true;
    const body = textos ? String(textos[String(h.n)] || '') : '';
    return body && terms.every((t) => body.includes(t));
  });
}

/* ------------------------------------------------------------------ */
/* Cifras: HARPACRISTA-cifrada.bok.mybible na pasta books do MySword  */
/* ------------------------------------------------------------------ */

function foldFileName(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s*\(\d+\)(?=(\.[a-z0-9]+)+$)/, '')
    .replace(/[^a-z0-9]/g, '');
}

/**
 * É o arquivo de cifras? Tolerante a caixa, acento, separador e
 * extensão: HARPACRISTA-cifrada.bok.mybible, harpa_crista_cifrada.mybible,
 * "Harpa Cristã Cifrada.bok" etc. Exige "harpa" e "cifra" no nome e
 * extensão de módulo MySword — nunca pega o arquivo de letra (710).
 */
export function isHarpaCifradaFileName(name) {
  const raw = String(name || '');
  if (!/\.(bok\.mybible|mybible|bok)$/i.test(raw.trim())) return false;
  const folded = foldFileName(raw.replace(/\.(bok\.mybible|mybible|bok)$/i, ''));
  return folded.includes('harpa') && folded.includes('cifra');
}

let cifradaDiagCache = null;
let cifradaDiagAt = 0;
// Resultado negativo também fica em cache por um tempo (lote A16):
// sem isto, cada abertura da aba Cifras repetia a varredura inteira
// das pastas. "Procurar de novo" passa force=true e ignora o cache.
const CIFRADA_NEGATIVE_TTL_MS = 60000;

/**
 * Acha o arquivo de cifras onde o aplicativo já acessa (Fabio relatou
 * em 19/12/2026: "o arquivo está lá" e a aba dizia não encontrado —
 * a busca antiga olhava só os módulos registrados com nome exato).
 * Agora procura, nesta ordem: módulos registrados de todos os tipos,
 * pastas das fontes registradas e pastas conhecidas do MySword/
 * aplicativo em cada armazenamento. Devolve { path, searched,
 * candidates } — diagnóstico honesto para a tela mostrar onde olhou
 * e que arquivos de Harpa viu, em vez de só "não encontrado".
 */
export async function findHarpaCifrada(force = false) {
  if (!force && cifradaDiagCache
    && (cifradaDiagCache.path || Date.now() - cifradaDiagAt < CIFRADA_NEGATIVE_TTL_MS)) {
    return cifradaDiagCache;
  }
  const diag = { path: '', searched: [], candidates: [] };
  if (!nativeBridge.isNative || !nativeBridge.isNative()) return diag;

  const consider = (path) => {
    const clean = String(path || '').trim();
    if (!clean) return false;
    const file = clean.split('/').pop() || '';
    if (foldFileName(file).includes('harpa') && /\.(bok\.mybible|mybible|bok)$/i.test(file)) {
      if (!diag.candidates.includes(clean)) diag.candidates.push(clean);
    }
    if (isHarpaCifradaFileName(file)) {
      diag.path = clean;
      return true;
    }
    return false;
  };

  // 1) Módulos registrados, todos os tipos numa chamada só (lote
  //    A16: eram 6 chamadas, uma por tipo; listModules() sem tipo
  //    devolve o registro inteiro, inclusive o .bok como livro).
  try {
    const res = await nativeBridge.listModules();
    const modules = res && Array.isArray(res.modules) ? res.modules : [];
    for (const m of modules) {
      if (consider(m && (m.path || m.filePath))) { cifradaDiagCache = diag; cifradaDiagAt = Date.now(); return diag; }
    }
  } catch (err) { /* sem registro listável: segue para as pastas */ }
  diag.searched.push('módulos registrados no aplicativo');

  // 2) Pastas das fontes registradas + pastas conhecidas.
  const folders = new Set();
  try {
    const res = await nativeBridge.listSources();
    const sources = res && Array.isArray(res.sources) ? res.sources : [];
    for (const src of sources) {
      const sp = String((src && (src.path || src.folderPath)) || '').trim();
      if (!sp) continue;
      if (consider(sp)) { cifradaDiagCache = diag; cifradaDiagAt = Date.now(); return diag; }
      folders.add(/\.[a-z0-9]+$/i.test(sp) ? sp.replace(/\/[^/]+$/, '') : sp);
    }
  } catch (err) { /* sem fontes listáveis */ }

  const roots = ['/storage/emulated/0'];
  try {
    const res = await nativeBridge.getStorageRoots();
    const list = res && Array.isArray(res.roots) ? res.roots : [];
    for (const r of list) {
      const rp = String((r && (r.path || r)) || '').replace(/\/$/, '');
      if (rp && !roots.includes(rp)) roots.push(rp);
    }
  } catch (err) { /* só o armazenamento interno */ }
  for (const root of roots) {
    // Sem a pasta Download do Android (regra do Fabio): módulo novo
    // só entra por EstudoBiblico/Download; cifras continuam achadas
    // em mysword/books e nas fontes registradas.
    for (const sub of ['mysword/books', 'MySword/books', 'mysword', 'EstudoBiblico/Download', 'EstudoBiblico/Modulos']) {
      folders.add(`${root}/${sub}`);
    }
  }

  for (const folder of folders) {
    diag.searched.push(folder);
    try {
      const res = await nativeBridge.fmListDirectory({ path: folder });
      const entries = res && Array.isArray(res.entries) ? res.entries : [];
      for (const e of entries) {
        if (e && e.isDirectory) continue;
        if (consider(e && (e.path || (folder + '/' + (e.name || ''))))) {
          cifradaDiagCache = diag;
          cifradaDiagAt = Date.now();
          return diag;
        }
      }
    } catch (err) { /* pasta ausente/sem permissão: segue */ }
  }

  cifradaDiagCache = diag;
  cifradaDiagAt = Date.now();
  return diag;
}

export async function findHarpaCifradaPath() {
  const diag = await findHarpaCifrada();
  return diag.path || '';
}

function rowField(row, name) {
  if (!row || typeof row !== 'object') return '';
  if (row[name] !== undefined) return row[name];
  const key = Object.keys(row).find((k) => k.toLowerCase() === name.toLowerCase());
  return key ? row[key] : '';
}

/**
 * Cifra de um hino no arquivo do tablet. O .bok guarda cada hino na
 * tabela `journal` (id/título = número, content = HTML, podendo ser
 * imagem do hino cifrado). Devolve { html, modulePath } ou null se o
 * arquivo/hino não estiver lá.
 */
let cifradaRegisteredPath = '';

/**
 * Autoriza SOMENTE o arquivo de cifras achado (Fabio, 19/12/2026:
 * o arquivo estava no tablet, mas a consulta era bloqueada com
 * "módulo fora da lista de fontes autorizadas" — .bok.mybible não
 * era formato registrável). Registra esse único arquivo como fonte
 * Livro MySword pelo caminho legítimo (addSource), sem afrouxar a
 * proteção para nenhum outro arquivo.
 */
async function ensureCifradaAuthorized(path) {
  if (!path || cifradaRegisteredPath === path) return;
  await nativeBridge.addSource({
    path,
    mode: 'file',
    recursive: false,
    resourceKind: 'book',
    formatId: 'mysword_bok'
  });
  cifradaRegisteredPath = path;
}

let cifraNumerosCache = null;
let cifraJournalIndexCache = null;
let cifraDataSchemaCache = null;

function quoteIdent(name) {
  return '"' + String(name || '').replace(/"/g, '""') + '"';
}

/** Número no começo do título ("2. SAUDOSA..." -> 2; "002" -> 2). */
function hymnNumberFromTitle(title) {
  const m = String(title || '').match(/^\s*0*(\d{1,3})\s*(?:[.\-–—:)]|\s|$)/);
  return m ? Number(m[1]) : 0;
}

function hymnNameFromTitle(title) {
  return foldText(String(title || '').replace(/^\s*0*\d{1,3}\s*[.\-–—:)]?\s*/, '')).trim();
}

/**
 * Índice da tabela `journal` (id + título de cada linha, uma consulta
 * só). No arquivo real do Fabio (19/12/2026) o título é
 * "1. CHUVAS DE GRAÇA" e há 641 linhas para 640 hinos — o id pode
 * estar deslocado (journalFTS mostra docid 2 para o hino 1), então
 * quem manda é o número/nome no título, nunca o id sozinho.
 */
async function loadCifraJournalIndex(path) {
  if (cifraJournalIndexCache && cifraJournalIndexCache.path === path) {
    return cifraJournalIndexCache.rows;
  }
  const res = await nativeBridge.queryModule(path, 'SELECT id, title FROM journal', []);
  const rows = (res && Array.isArray(res.rows) ? res.rows : []).map((row) => {
    const title = String(rowField(row, 'title') || '');
    return {
      id: rowField(row, 'id'),
      title,
      numero: hymnNumberFromTitle(title),
      nome: hymnNameFromTitle(title)
    };
  });
  cifraJournalIndexCache = { path, rows };
  return rows;
}

/** Colunas reais da tabela `data` (varia conforme o conversor). */
async function loadCifraDataSchema(path) {
  if (cifraDataSchemaCache && cifraDataSchemaCache.path === path) {
    return cifraDataSchemaCache.cols;
  }
  let cols = [];
  try {
    const res = await nativeBridge.queryModule(path, 'PRAGMA table_info("data")', []);
    cols = (res && Array.isArray(res.rows) ? res.rows : [])
      .map((row) => String(rowField(row, 'name') || ''))
      .filter(Boolean);
  } catch (err) { cols = []; }
  cifraDataSchemaCache = { path, cols };
  return cols;
}

function cifraContentKind(raw) {
  const text = String(raw || '');
  if (!text.trim()) return 'vazio';
  if (/^\[BLOB\b/i.test(text.trim())) return 'imagem';
  if (/<img\b/i.test(text)) return 'imagem-html';
  if (/\[[A-G][#b]?(?:m|maj|min|dim|aug|sus|add)?\d*(?:\/[A-G][#b]?)?\]/.test(text)) return 'cifra-texto';
  if (/<(?:p|br|div|span|b|strong|i|em)\b/i.test(text)) return 'html';
  if (text.trim().length > 1000 && !/\s/.test(text.trim().slice(0, 200))) return 'imagem';
  return 'texto';
}

/** Números de imagem citados no HTML (src='2.jpg' -> 2). */
function imgNumbersInHtml(raw) {
  const nums = [];
  const re = /<img\b[^>]*\bsrc\s*=\s*['"]?[^'">]*?0*(\d{1,3})\.(?:jpe?g|png|gif|webp)\b/gi;
  let m;
  while ((m = re.exec(String(raw || ''))) !== null) nums.push(Number(m[1]));
  return nums;
}

/** Números de hino presentes no arquivo de cifras (para o selo da lista). */
export async function loadHarpaCifraNumeros() {
  if (cifraNumerosCache) return cifraNumerosCache;
  const path = await findHarpaCifradaPath();
  if (!path) return null;
  await ensureCifradaAuthorized(path);
  const numeros = new Set();
  const journal = await loadCifraJournalIndex(path).catch(() => []);
  for (const row of journal) if (row.numero) numeros.add(row.numero);
  // Imagens guardadas pelo nome na tabela data (ex.: id "2.jpg").
  try {
    const cols = await loadCifraDataSchema(path);
    const idCol = cols.find((c) => /^(id|name|filename|file|path|src)$/i.test(c));
    if (idCol) {
      const res = await nativeBridge.queryModule(
        path, `SELECT ${quoteIdent(idCol)} AS v FROM "data"`, []
      );
      for (const row of (res && Array.isArray(res.rows) ? res.rows : [])) {
        const m = String(rowField(row, 'v') || '').match(/(?:^|\/)0*(\d{1,3})\.(?:jpe?g|png|gif|webp)$/i);
        if (m) numeros.add(Number(m[1]));
      }
    }
  } catch (err) { /* selo fica só pelo journal */ }
  cifraNumerosCache = numeros;
  return numeros;
}

/**
 * Cifra de um hino, busca robusta (Fabio, 19/12/2026, hino 2:
 * "Sem cifra deste hino no arquivo" com o arquivo presente).
 * A busca antiga só tentava id/título exatos ("002"/"2"), mas no
 * arquivo real o título é "2. SAUDOSA LEMBRANÇA", o id pode estar
 * deslocado e a página/imagem da cifra mora na tabela `data`
 * (HTML terminando em <img src='2.jpg'/>). Agora, nesta ordem:
 * 1) journal pelo número no título, depois pelo nome do hino, depois
 *    id igual/deslocado somente se o título confirmar o hino;
 * 2) data pela imagem citada no conteúdo ('2.jpg'/'002.jpg'), pelo
 *    id/nome do arquivo e por título/relativeorder confirmados;
 * 3) se nada servir, devolve diagnóstico (o que foi procurado e os
 *    títulos vizinhos achados) para a tela mostrar — nunca inventa
 *    cifra e nunca mostra a letra pura como se fosse cifra.
 */
export async function loadHarpaCifra(numero, titulo = '') {
  const n = Number(numero) || 0;
  const path = await findHarpaCifradaPath();
  if (!path) return null;
  const diag = { searched: [], neighbors: [], journal: null };
  let registerError = '';
  try {
    await ensureCifradaAuthorized(path);
  } catch (err) {
    registerError = err && err.message ? err.message : String(err || '');
  }
  const nomeAlvo = foldText(titulo).trim();
  const finish = (raw, origem) => {
    const formatted = formatMySwordDictionaryData(raw);
    return { html: formatted.html, modulePath: path, origem, diag };
  };

  // 1) journal: número no título manda; nome confirma; id só com título.
  let journal = [];
  let journalHtmlFallback = '';
  try {
    journal = await loadCifraJournalIndex(path);
  } catch (err) {
    if (!registerError && err && err.message) registerError = err.message;
  }
  diag.searched.push(`tabela journal (${journal.length} linhas) pelo título "${n}." e pelo nome do hino`);
  for (const vizinho of [n - 1, n + 1]) {
    const hit = journal.find((r) => r.numero === vizinho);
    if (hit) diag.neighbors.push({ n: vizinho, title: hit.title });
  }
  let journalRow = journal.find((r) => r.numero === n) || null;
  if (!journalRow && nomeAlvo) {
    journalRow = journal.find((r) => r.nome && (r.nome === nomeAlvo || r.nome.includes(nomeAlvo))) || null;
  }
  if (!journalRow) {
    journalRow = journal.find((r) =>
      [n, n + 1, n - 1].includes(Number(r.id)) && r.numero === n) || null;
  }
  if (journalRow) {
    diag.journal = { id: journalRow.id, title: journalRow.title };
    try {
      const res = await nativeBridge.queryModule(
        path, 'SELECT id, title, content FROM journal WHERE id = ? LIMIT 1', [journalRow.id]
      );
      const rows = res && Array.isArray(res.rows) ? res.rows : [];
      const raw = rows.length ? String(rowField(rows[0], 'content') || '') : '';
      const kind = cifraContentKind(raw);
      if (kind === 'imagem-html' || kind === 'cifra-texto') {
        return finish(raw, 'journal');
      }
      if (kind === 'html') journalHtmlFallback = raw;
      if (kind === 'imagem') return finish(`<p><img src='${n}.jpg'/></p>`, 'journal-imagem');
      if (kind === 'texto') {
        diag.searched.push('o journal traz só a letra deste hino, sem cifra nem imagem — procurei a cifra na tabela data');
      }
    } catch (err) {
      if (!registerError && err && err.message) registerError = err.message;
    }
  }

  // 2) data: página/imagem da cifra.
  const cols = await loadCifraDataSchema(path).catch(() => []);
  const col = (names) => cols.find((c) => names.includes(c.toLowerCase())) || '';
  const contentCol = col(['content', 'conteudo', 'data', 'html', 'texto']);
  const idCol = col(['id', 'name', 'filename', 'file', 'file_name', 'path', 'src', 'nome', 'arquivo']);
  const titleCol = col(['title', 'titulo']);
  const orderCol = col(['relativeorder', 'relative_order', 'ordem', 'position', 'posicao']);
  diag.searched.push(
    `tabela data (colunas: ${cols.join(', ') || 'não lidas'}) pela imagem "${n}.jpg"/"${pad3(n)}.jpg" no conteúdo, pelo nome do arquivo e pela ordem/título`
  );
  const acceptDataRaw = (raw, matchedBy) => {
    const kind = cifraContentKind(raw);
    if (kind === 'vazio') return null;
    const imgNums = imgNumbersInHtml(raw);
    // Página que cita imagem de outro hino não é a cifra deste.
    if (imgNums.length && !imgNums.includes(n)) return null;
    if (kind === 'imagem') return finish(`<p><img src='${n}.jpg'/></p>`, matchedBy);
    if (kind === 'imagem-html' || kind === 'cifra-texto' || kind === 'html') {
      return finish(raw, matchedBy);
    }
    return null;
  };
  if (contentCol) {
    const qContent = quoteIdent(contentCol);
    const selectCols = [idCol, titleCol, orderCol, contentCol].filter(Boolean)
      .map(quoteIdent).join(', ');
    const tryDataQuery = async (where, params, matchedBy, requireImg = false) => {
      try {
        const res = await nativeBridge.queryModule(
          path, `SELECT ${selectCols} FROM "data" WHERE ${where} LIMIT 5`, params
        );
        for (const row of (res && Array.isArray(res.rows) ? res.rows : [])) {
          const rawRow = String(rowField(row, contentCol) || '');
          if (requireImg && !imgNumbersInHtml(rawRow).includes(n)) continue;
          const hit = acceptDataRaw(rawRow, matchedBy);
          if (hit) return hit;
        }
      } catch (err) {
        if (!registerError && err && err.message) registerError = err.message;
      }
      return null;
    };

    // 2a) imagem citada no conteúdo da página (src='2.jpg' etc.).
    const likePatterns = [];
    for (const base of [`${n}.jpg`, `${pad3(n)}.jpg`, `${n}.jpeg`, `${pad3(n)}.jpeg`, `${n}.png`, `${pad3(n)}.png`]) {
      likePatterns.push(`%'${base}'%`, `%"${base}"%`, `%/${base}'%`, `%/${base}"%`, `%= ${base}%`, `%=${base}%`);
    }
    let hit = await tryDataQuery(
      likePatterns.map(() => `${qContent} LIKE ?`).join(' OR '),
      likePatterns,
      'data-imagem-no-conteudo'
    );
    if (hit) return hit;

    // 2b) linha da imagem pelo nome/id do arquivo.
    if (idCol) {
      const names = [`${n}.jpg`, `${pad3(n)}.jpg`, `${n}.jpeg`, `${pad3(n)}.jpeg`,
        `${n}.png`, `${pad3(n)}.png`, String(n), pad3(n)];
      hit = await tryDataQuery(
        `${quoteIdent(idCol)} IN (${names.map(() => '?').join(', ')}) COLLATE NOCASE`,
        names,
        'data-nome-do-arquivo'
      );
      if (hit) return hit;
    }

    // 2c) título da página começando com o número ou com o nome.
    if (titleCol) {
      const patterns = [`${n}.%`, `${n} %`, `${pad3(n)}%`];
      if (titulo) patterns.push(`%${titulo}%`);
      hit = await tryDataQuery(
        patterns.map(() => `${quoteIdent(titleCol)} LIKE ?`).join(' OR '),
        patterns,
        'data-titulo'
      );
      if (hit) return hit;
    }

    // 2d) ordem da página, só aceitando se a página confirmar o hino
    // (imagem citada é a deste hino — acceptDataRaw já barra outra).
    if (orderCol) {
      hit = await tryDataQuery(
        `${quoteIdent(orderCol)} IN (?, ?, ?)`,
        [n, n + 1, n - 1],
        'data-ordem',
        true
      );
      if (hit) return hit;
    }
  }

  if (journalHtmlFallback) return finish(journalHtmlFallback, 'journal-html');
  return { html: '', modulePath: path, error: registerError, diag };
}

/* ------------------------------------------------------------------ */
/* Áudio local do hino (pasta do cartão indicada pelo Fabio)           */
/* ------------------------------------------------------------------ */

// Listagem da pasta guardada na sessão: trocar de hino não relista
// os 640 arquivos; "Procurar de novo" força relistar (cartão
// recolocado, arquivo novo).
let audioListCache = null;

function normalizeAudioName(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// Pasta resolvida andando pelas pastas reais do aparelho, como a
// Biblioteca faz quando o Fabio escolhe a pasta navegando: o
// caminho digitado pode não casar com o nome real no cartão
// (acento gravado de outro jeito, maiúscula, espaço a mais) e o
// File.exists() do Android responde "não existe" também sem
// permissão. Por isso: tenta o caminho exato, depois a pasta
// guardada da última vez, depois anda raiz -> gospel -> audio ->
// pasta dos 640 casando o nome sem acento/caixa, e só então diz
// que não achou. A pasta achada fica guardada para a próxima vez.
const HARPA_AUDIO_FOLDER_KEY = 'estudo_biblico_harpa_audio_folder_v1';
let audioFolderCache = '';

function readSavedAudioFolder() {
  try {
    return String(window.localStorage.getItem(HARPA_AUDIO_FOLDER_KEY) || '').trim();
  } catch (err) {
    return '';
  }
}

function saveAudioFolder(path) {
  audioFolderCache = path || '';
  try {
    if (path) window.localStorage.setItem(HARPA_AUDIO_FOLDER_KEY, path);
  } catch (err) { /* sem localStorage: vale só nesta sessão */ }
}

async function tryListDir(path) {
  try {
    const res = await nativeBridge.listDirectoryQuiet(path, 'audio');
    return {
      path: String((res && res.currentPath) || path),
      directories: (Array.isArray(res && res.directories) ? res.directories : [])
        .filter((d) => d && d.name && d.path)
        .map((d) => ({ name: String(d.name), path: String(d.path) })),
      files: (Array.isArray(res && res.files) ? res.files : [])
        .filter((f) => f && f.name && f.path)
        .map((f) => ({ name: String(f.name), path: String(f.path) }))
    };
  } catch (err) {
    return null;
  }
}

function pickDir(directories, predicate) {
  return directories.find((d) => predicate(normalizeAudioName(d.name))) || null;
}

async function walkToHarpaAudioFolder(rootPath) {
  const root = await tryListDir(rootPath);
  if (!root) return null;
  // A pasta dos 640 pode estar direto na raiz ou um nível abaixo.
  const direct = pickDir(root.directories,
    (n) => n.includes('640') && n.includes('harpa'));
  if (direct) return tryListDir(direct.path);
  const gospel = pickDir(root.directories, (n) => n === 'gospel' || n.includes('gospel'));
  const branches = gospel ? [gospel] : root.directories.slice(0, 40);
  for (const branch of branches) {
    const level1 = await tryListDir(branch.path);
    if (!level1) continue;
    const hit1 = pickDir(level1.directories,
      (n) => n.includes('640') && n.includes('harpa'));
    if (hit1) return tryListDir(hit1.path);
    const audio = pickDir(level1.directories, (n) => n === 'audio' || n.includes('audio'));
    const level2Dirs = audio ? [audio] : level1.directories.slice(0, 40);
    for (const dir2 of level2Dirs) {
      const level2 = await tryListDir(dir2.path);
      if (!level2) continue;
      const hit2 = pickDir(level2.directories,
        (n) => (n.includes('640') && n.includes('harpa')) || n.includes('harpa crista'));
      if (hit2) return tryListDir(hit2.path);
      // Já estamos dentro de gospel/audio: a pasta pode ter outro
      // nome, mas guardar os áudios direto nela.
      if (audio && level2.files.length) return level2;
    }
    if (gospel && level1.files.length) return level1;
  }
  return null;
}

async function resolveHarpaAudioListing(force = false) {
  const candidates = [];
  if (!force && audioFolderCache) candidates.push(audioFolderCache);
  const saved = readSavedAudioFolder();
  if (saved && !candidates.includes(saved)) candidates.push(saved);
  for (const candidate of candidates) {
    const listing = await tryListDir(candidate);
    if (listing) {
      saveAudioFolder(listing.path);
      return listing;
    }
  }
  // Pasta guardada que não existe neste aparelho (veio de outro
  // aparelho ou o cartão saiu): esquece sem erro e procura nas
  // raízes reais daqui.
  if (saved) {
    audioFolderCache = '';
    try { window.localStorage.removeItem(HARPA_AUDIO_FOLDER_KEY); } catch (err) { /* idem */ }
  }
  let roots = [];
  try {
    const res = await nativeBridge.getStorageRoots();
    roots = (Array.isArray(res && res.roots) ? res.roots : [])
      .map((r) => String((r && r.path) || '')).filter(Boolean);
  } catch (err) { /* segue com a raiz interna conhecida abaixo */ }
  if (!roots.includes('/storage/emulated/0')) roots.push('/storage/emulated/0');
  // Cartão primeiro: é onde a pasta do Fabio mora, quando há cartão.
  roots.sort((a, b) => (a.includes('emulated') ? 1 : 0) - (b.includes('emulated') ? 1 : 0));
  for (const rootPath of roots) {
    const exact = await tryListDir(`${rootPath.replace(/\/+$/, '')}/${HARPA_AUDIO_RELATIVE_FOLDER}`);
    if (exact) {
      saveAudioFolder(exact.path);
      return exact;
    }
  }
  for (const rootPath of roots) {
    const listing = await walkToHarpaAudioFolder(rootPath);
    if (listing) {
      saveAudioFolder(listing.path);
      return listing;
    }
  }
  return null;
}

/** Pasta escolhida pelo Fabio neste aparelho (botão da tela). */
export function setHarpaAudioFolder(path) {
  const clean = String(path || '').trim();
  if (!clean) return;
  saveAudioFolder(clean);
  audioListCache = null;
}

async function listHarpaAudioFiles(force = false) {
  if (!force && audioListCache) return audioListCache;
  const listing = await resolveHarpaAudioListing(force);
  if (!listing) {
    // Sem listar nada: ou falta a permissão de acesso a todos os
    // arquivos (o Android esconde a pasta inteira), ou a pasta não
    // está no aparelho. A tela precisa saber qual dos dois.
    let granted = true;
    try {
      const perm = await nativeBridge.checkStoragePermission();
      granted = !perm || perm.granted !== false;
    } catch (err) { /* sem resposta: trata como pasta ausente */ }
    const err = new Error(granted ? 'pasta' : 'permissao');
    err.reason = granted ? 'pasta' : 'permissao';
    throw err;
  }
  audioListCache = listing.files;
  return listing.files;
}

/** Abre a tela do Android para conceder o acesso a todos os arquivos. */
export async function requestHarpaAudioPermission() {
  try {
    await nativeBridge.requestStoragePermission();
  } catch (err) { /* a tela de aviso continua com Procurar de novo */ }
  audioListCache = null;
  audioFolderCache = '';
}

/**
 * Acha o áudio do hino na pasta do cartão: o nome do arquivo começa
 * com o número e o nome do hino (Fabio, 20/12/2026). Casa primeiro
 * pelo número no início do nome (com ou sem zeros à esquerda,
 * separador qualquer) e, havendo mais de um, prefere o que também
 * traz o título; sem número casando, tenta pelo título. Nunca
 * lança: devolve { path, name, total } ou { path: '', reason,
 * total } com reason 'pasta' (pasta inacessível/ausente) ou
 * 'arquivo' (pasta lida, hino sem arquivo nela).
 */
export async function findHarpaAudio(numero, titulo, { force = false } = {}) {
  const n = Number(numero) || 0;
  let files;
  try {
    files = await listHarpaAudioFiles(force);
  } catch (err) {
    audioListCache = null;
    return {
      path: '', name: '', total: 0,
      reason: err && err.reason === 'permissao' ? 'permissao' : 'pasta',
      folder: audioFolderCache || readSavedAudioFolder() || ''
    };
  }
  const tituloNorm = normalizeAudioName(titulo);
  const byNumber = files.filter((f) => {
    const m = f.name.match(/^\s*0*(\d{1,3})(?=[\s._\-–—)]|$)/);
    return m && Number(m[1]) === n;
  });
  let chosen = null;
  if (byNumber.length === 1) {
    chosen = byNumber[0];
  } else if (byNumber.length > 1) {
    chosen = byNumber.find((f) => tituloNorm
      && normalizeAudioName(f.name).includes(tituloNorm))
      || byNumber.slice().sort((a, b) => a.name.length - b.name.length)[0];
  } else if (tituloNorm) {
    chosen = files.find((f) => normalizeAudioName(f.name).includes(tituloNorm)) || null;
  }
  if (!chosen) return { path: '', name: '', total: files.length, reason: 'arquivo', folder: audioFolderCache };
  return { path: chosen.path, name: chosen.name, total: files.length, reason: '', folder: audioFolderCache };
}

// FIM harpa-service.js

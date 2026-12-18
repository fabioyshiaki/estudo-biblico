/**
 * Módulos de APLICAÇÕES do Estudo Bíblico (.ebapp) — tipo próprio, que não
 * existe no MySword, para recursos que não são Bíblia, comentário,
 * dicionário nem livro (613 Mandamentos, Nave, Profecias, pessoas,
 * eventos, geografia, referências cruzadas, conteúdo das abas...).
 *
 * Regra permanente do Fabio (18/12/2026): leveza no aplicativo, mínimo
 * embutido; dado de recurso vira módulo externo que ele baixa e fica no
 * tablet. Arquivo SQLite com Details + EbAppMeta + EbDados(chave, parte,
 * dados JSON em pedaços). Pasta padrão:
 * /storage/emulated/0/EstudoBiblico/Modulos/Aplicacoes/
 * Registro nativo resourceKind 'application', formatId 'eb_app'; leitura
 * somente leitura via queryModule (só módulo registrado é legível).
 * Sem o módulo: erro honesto em pt-BR com arquivo e pasta — nunca tela
 * vazia nem erro cru.
 */

import { nativeBridge } from '../bridge/native-bridge.js';

export const EBAPP_FOLDER = '/storage/emulated/0/EstudoBiblico/Modulos/Aplicacoes/';

export const EBAPP_SPECS = Object.freeze({
  mandamentos613: { fileName: 'Mandamentos613_PT_ARC.ebapp', abbr: 'M613PT', rotulo: 'o módulo dos 613 Mandamentos' },
  'nave-topicos': { fileName: 'NaveTopicos_PT_ARC.ebapp', abbr: 'NavePT', rotulo: 'o módulo do Índice Tópico de Nave' },
  profecias: { fileName: 'Profecias_PT_ARC.ebapp', abbr: 'ProfeciasPT', rotulo: 'o módulo das Profecias' },
  pessoas: { fileName: 'PessoasTheographic.ebapp', abbr: 'PessoasTheo', rotulo: 'o módulo de Pessoas e Genealogia (Theographic)' },
  eventos: { fileName: 'EventosTheographic.ebapp', abbr: 'EventosTheo', rotulo: 'o módulo de Eventos (Theographic)' },
  geografia: { fileName: 'GeografiaBiblica.ebapp', abbr: 'GeografiaBib', rotulo: 'o módulo de Geografia Bíblica (OpenBible)' },
  'fotos-aereas': { fileName: 'FotosAereasDalman.ebapp', abbr: 'Dalman1925', rotulo: 'o módulo de Fotos Aéreas Históricas (Dalman 1925)' },
  'referencias-cruzadas': { fileName: 'ReferenciasCruzadas.ebapp', abbr: 'RefsCruzadas', rotulo: 'o módulo de Referências Cruzadas (OpenBible)' },
  deuterocanonicos: { fileName: 'DeuterocanonicosPT.ebapp', abbr: 'DeuteroPT', rotulo: 'o módulo complementar deuterocanônico em português' },
  epigrafes: { fileName: 'EpigrafesPT.ebapp', abbr: 'EpigrafesPT', rotulo: 'o módulo de Epígrafes em português' },
  'conteudo-visual': { fileName: 'ConteudoVisual.ebapp', abbr: 'ConteudoVisual', rotulo: 'o módulo de Conteúdo do Estúdio Visual (Milagres, Parábolas, Harmonia, Festas, Medidas e estrutura literária)' },
  'introducoes-livros': { fileName: 'IntroducoesLivros.ebapp', abbr: 'IntrosLivros', rotulo: 'o módulo de Introduções dos Livros' }
});

export function ebappMissingMessage(id) {
  const spec = EBAPP_SPECS[id] || { fileName: `${id}.ebapp`, rotulo: 'o módulo' };
  return `Falta ${spec.rotulo} no tablet. Baixe o arquivo ${spec.fileName} na conversa, `
    + `coloque em ${EBAPP_FOLDER} (ou jogue em EstudoBiblico/Download que o aplicativo organiza), `
    + 'atualize as fontes em Configurações e toque em "Tentar de novo".';
}

const pathCache = new Map();
const dataCache = new Map();

function rowField(row, name) {
  if (!row || typeof row !== 'object') return '';
  if (row[name] !== undefined) return row[name];
  const key = Object.keys(row).find((k) => k.toLowerCase() === name.toLowerCase());
  return key ? row[key] : '';
}

export async function findEbAppPath(id) {
  if (pathCache.has(id)) return pathCache.get(id);
  const spec = EBAPP_SPECS[id];
  if (!spec) throw new Error(`Módulo de aplicação desconhecido: ${id}.`);
  if (!nativeBridge.isNative || !nativeBridge.isNative()) {
    throw new Error(ebappMissingMessage(id));
  }
  let modules = [];
  try {
    const res = await nativeBridge.listModules('application');
    modules = res && Array.isArray(res.modules) ? res.modules : [];
  } catch (err) { modules = []; }
  if (!modules.length) {
    try {
      const res = await nativeBridge.listModules();
      modules = res && Array.isArray(res.modules) ? res.modules : [];
    } catch (err) { modules = []; }
  }
  const hit = modules.find((m) => {
    const path = String((m && m.path) || '');
    const file = String((m && m.fileName) || path.split('/').pop() || '');
    const abbr = String((m && (m.abbr || m.abbreviation)) || '');
    return file.toLowerCase() === spec.fileName.toLowerCase()
      || abbr.toLowerCase() === spec.abbr.toLowerCase();
  });
  if (!hit || !hit.path) throw new Error(ebappMissingMessage(id));
  pathCache.set(id, hit.path);
  return hit.path;
}

export async function isEbAppInstalled(id) {
  try {
    await findEbAppPath(id);
    return true;
  } catch (err) {
    return false;
  }
}

/** Lê um JSON guardado em EbDados (chave, parte, dados) do módulo. */
export async function loadEbAppJson(id, key = 'dados') {
  const cacheKey = `${id}:${key}`;
  if (dataCache.has(cacheKey)) return dataCache.get(cacheKey);
  const path = await findEbAppPath(id);
  const res = await nativeBridge.queryModule(
    path,
    'SELECT parte, dados FROM EbDados WHERE chave = ? ORDER BY parte ASC',
    [key]
  );
  const rows = res && Array.isArray(res.rows) ? res.rows : [];
  if (!rows.length) {
    const spec = EBAPP_SPECS[id] || {};
    throw new Error(`O módulo ${spec.fileName || id} está instalado, mas veio sem os dados "${key}". Baixe o arquivo de novo na conversa e substitua o da pasta de Aplicações.`);
  }
  const text = rows.map((row) => String(rowField(row, 'dados') || '')).join('');
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    const spec = EBAPP_SPECS[id] || {};
    throw new Error(`O módulo ${spec.fileName || id} está danificado (dados ilegíveis). Baixe o arquivo de novo na conversa e substitua o da pasta de Aplicações.`);
  }
  dataCache.set(cacheKey, parsed);
  return parsed;
}

export function clearEbAppCache(id = '') {
  if (!id) {
    pathCache.clear();
    dataCache.clear();
    return;
  }
  pathCache.delete(id);
  [...dataCache.keys()].forEach((k) => {
    if (k.startsWith(`${id}:`)) dataCache.delete(k);
  });
}

/**
 * Portão de carregamento para abas: mostra "carregando", carrega o dado do
 * módulo e chama render(); sem módulo, aviso honesto com Tentar de novo.
 * Devolve função de limpeza (contrato das abas do Estúdio Visual).
 */
export function mountEbAppGate(containerEl, id, loadFn, renderFn) {
  let cancelled = false;
  let cleanup = null;
  const spec = EBAPP_SPECS[id] || { rotulo: 'o módulo' };
  const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  function showLoading() {
    containerEl.innerHTML = `<section class="vs-card"><div class="vs-card-title">Carregando ${esc(spec.rotulo)}…</div></section>`;
  }
  function showError(err) {
    containerEl.innerHTML = `
      <section class="vs-card">
        <div class="vs-card-title">Módulo não instalado</div>
        <p style="margin:8px 0;">${esc(err && err.message ? err.message : ebappMissingMessage(id))}</p>
        <button type="button" class="vs-chip-btn" data-ebapp-retry="1">Tentar de novo</button>
      </section>`;
    containerEl.querySelector('[data-ebapp-retry]')?.addEventListener('click', () => {
      clearEbAppCache(id);
      start();
    });
  }
  async function start() {
    showLoading();
    try {
      await loadFn();
      if (cancelled) return;
      cleanup = renderFn() || null;
    } catch (err) {
      if (!cancelled) showError(err);
    }
  }
  start();
  return () => {
    cancelled = true;
    if (typeof cleanup === 'function') cleanup();
  };
}

export const ebAppAdapter = Object.freeze({
  formatId: 'eb_app',
  resourceKind: 'application',
  label: 'Aplicação Estudo Bíblico (.ebapp)',
  extensions: ['.ebapp']
});

/**
 * Bancos do ponto 6 (Geografia/Arqueologia/Mapas, 18/12/2026):
 * - OcupacaoArqueologica.ebapp — sítios e fases de ocupação do Sul do
 *   Levante (From Villages to Empires, CC BY 4.0), cruzados por
 *   coordenada com os lugares do módulo GeografiaBiblica. Proximidade
 *   NÃO é identificação: o cruzamento guarda distância, faixa e
 *   ambiguidade, e a tela declara isso.
 * Leitura somente leitura via ebapp.js; sem módulo, erro honesto em
 * pt-BR com arquivo e pasta. Nomes originais em inglês ficam só como
 * busca/procedência — exibição é pt-BR.
 */

import { loadEbAppJson, ebappMissingMessage } from './ebapp.js';
import { appLogger } from '../core/logger.js';

export function ponto6SearchKey(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatYearPt(year) {
  const n = Math.trunc(Number(year));
  if (!Number.isFinite(n) || n === 0) return '';
  return n < 0 ? `${Math.abs(n)} a.C.` : `${n} d.C.`;
}

export function formatYearRangePt(start, end) {
  const a = formatYearPt(start);
  const b = formatYearPt(end);
  if (a && b) return a === b ? a : `${a} – ${b}`;
  return a || b;
}

// ---------------------------------------------------------------------
// Ocupação Arqueológica
// ---------------------------------------------------------------------

let ocupacaoPromise = null;
let ocupacaoBanco = null;
let ocupacaoError = '';

function decodeRows(payload, listKey) {
  const campos = Array.isArray(payload && payload.campos) ? payload.campos : [];
  const rows = Array.isArray(payload && payload[listKey]) ? payload[listKey] : [];
  return rows.map((row) => {
    const obj = {};
    campos.forEach((campo, idx) => { obj[campo] = Array.isArray(row) ? row[idx] : undefined; });
    return obj;
  });
}

async function loadOcupacao() {
  const [resumo, cruzamentos, sitiosPayload, fasesPayload] = await Promise.all([
    loadEbAppJson('ocupacao-arqueologica', 'resumo'),
    loadEbAppJson('ocupacao-arqueologica', 'cruzamentos'),
    loadEbAppJson('ocupacao-arqueologica', 'sitios'),
    loadEbAppJson('ocupacao-arqueologica', 'fases')
  ]);
  const sitios = decodeRows(sitiosPayload, 'sitios');
  const fases = decodeRows(fasesPayload, 'fases');
  const sitioById = new Map(sitios.map((s) => [s.id, s]));
  const fasesBySitio = new Map();
  for (const fase of fases) {
    let list = fasesBySitio.get(fase.sitioId);
    if (!list) {
      list = [];
      fasesBySitio.set(fase.sitioId, list);
    }
    list.push(fase);
  }
  for (const list of fasesBySitio.values()) {
    list.sort((a, b) => (Number(a.anoInicio) || 0) - (Number(b.anoInicio) || 0));
  }
  const cruzamentoByLugarIdx = new Map();
  for (const cruz of (Array.isArray(cruzamentos.cruzamentos) ? cruzamentos.cruzamentos : [])) {
    if (Number.isInteger(cruz.lugarIdx)) cruzamentoByLugarIdx.set(cruz.lugarIdx, cruz);
  }
  return {
    resumo,
    cruzamentos,
    sitios,
    fases,
    sitioById,
    fasesBySitio,
    cruzamentoByLugarIdx,
    legendas: (resumo && resumo.legendas) || {}
  };
}

/** Pré-carrega o módulo de ocupação; resolve false sem módulo (aviso em pt-BR guardado). */
export function ensureOccupationLoaded() {
  if (ocupacaoBanco) return Promise.resolve(true);
  if (ocupacaoPromise) return ocupacaoPromise;
  ocupacaoPromise = loadOcupacao()
    .then((banco) => {
      ocupacaoBanco = banco;
      ocupacaoError = '';
      return true;
    })
    .catch((err) => {
      ocupacaoError = (err && err.message) ? err.message : ebappMissingMessage('ocupacao-arqueologica');
      appLogger.warn('OCUPACAO', 'módulo de ocupação arqueológica não carregado', err);
      return false;
    })
    .finally(() => {
      if (!ocupacaoBanco) ocupacaoPromise = null;
    });
  return ocupacaoPromise;
}

export function getOccupationLoadError() {
  return ocupacaoBanco ? '' : ocupacaoError;
}

function legendaDe(banco, grupo, cod) {
  const list = banco.legendas[grupo];
  const idx = Math.trunc(Number(cod));
  if (!Array.isArray(list) || !Number.isFinite(idx) || idx < 0 || idx >= list.length) return '';
  return String(list[idx] || '');
}

function decodeFase(banco, fase) {
  const subtipos = (Array.isArray(fase.subtiposCod) ? fase.subtiposCod : [])
    .map((cod) => legendaDe(banco, 'subtipos', cod))
    .filter(Boolean);
  return {
    periodo: legendaDe(banco, 'periodos', fase.periodoCod),
    anos: formatYearRangePt(fase.anoInicio, fase.anoFim),
    tipo: legendaDe(banco, 'tipos', fase.tipoCod),
    subtipos,
    morfologia: legendaDe(banco, 'morfologias', fase.morfologiaCod),
    estado: legendaDe(banco, 'estados', fase.estadoCod),
    tamanhoHa: (fase.tamanhoHa === null || fase.tamanhoHa === undefined)
      ? null : Number(fase.tamanhoHa),
    qualidadeTamanho: legendaDe(banco, 'qualidadeTamanho', fase.qualidadeTamanhoCod),
    fonte: legendaDe(banco, 'fontes', fase.fonteCod),
    fonteId: String(fase.fonteId || ''),
    paginas: String(fase.paginas || ''),
    fonteAlt: legendaDe(banco, 'fontes', fase.fonteAltCod),
    fonteAltId: String(fase.fonteAltId || ''),
    fonteAltPaginas: String(fase.fonteAltPaginas || ''),
    tamanhoAltHa: (fase.tamanhoAltHa === null || fase.tamanhoAltHa === undefined)
      ? null : Number(fase.tamanhoAltHa)
  };
}

/**
 * Fases de ocupação do(s) sítio(s) cruzado(s) com um lugar bíblico
 * (índice no módulo GeografiaBiblica). Devolve null quando o módulo não
 * está carregado ou o lugar não tem cruzamento dentro do limiar —
 * nunca inventa vínculo. Ambíguo devolve os dois candidatos, sem
 * escolher um.
 */
export function getOccupationForPlace(datasetIndex) {
  if (!ocupacaoBanco) return null;
  const idx = Math.trunc(Number(datasetIndex));
  if (!Number.isFinite(idx) || idx < 0) return null;
  const cruz = ocupacaoBanco.cruzamentoByLugarIdx.get(idx);
  if (!cruz) return null;
  const candidatos = (Array.isArray(cruz.candidatos) ? cruz.candidatos : [])
    .map((cand) => {
      const sitio = ocupacaoBanco.sitioById.get(cand.sitio);
      if (!sitio) return null;
      return {
        sitioId: cand.sitio,
        distanciaM: Number(cand.distanciaM),
        nome: sitio.nomeExibicao || '',
        nomeAlt: sitio.nomeAltExibicao || '',
        nomeAntigo: sitio.nomeAntigoExibicao || '',
        latitude: Number(sitio.latitude),
        longitude: Number(sitio.longitude),
        qualidadeLocalizacao: legendaDe(ocupacaoBanco, 'qualidadeLocalizacao', sitio.qualidadeLocalizacaoCod),
        fases: (ocupacaoBanco.fasesBySitio.get(cand.sitio) || [])
          .map((fase) => decodeFase(ocupacaoBanco, fase))
      };
    })
    .filter(Boolean);
  if (!candidatos.length) return null;
  const resumo = ocupacaoBanco.resumo || {};
  return {
    lugar: cruz.lugar || '',
    ambiguo: Boolean(cruz.ambiguo),
    faixaProximidade: cruz.faixaProximidade || '',
    nomeAntigoConfere: Boolean(cruz.nomeAntigoConfere),
    distanciaSegundoSitioM: Number(cruz.distanciaSegundoSitioM),
    limiarM: Number(ocupacaoBanco.cruzamentos.limiarM) || 500,
    candidatos,
    cobertura: (resumo.cobertura && resumo.cobertura.descricao) || '',
    coberturaPeriodo: (resumo.cobertura && resumo.cobertura.periodo) || '',
    incerteza: (resumo.cruzamento && resumo.cruzamento.incerteza) || '',
    atribuicao: resumo.atribuicao || '',
    fonte: resumo.fonte || ''
  };
}


/**
 * Fases de um sítio pelo nome de busca exato (cartão do lugar nos Mapas,
 * Item 43): conferência de área ocupada em hectares por fase.
 * Nome exato apenas — proximidade/homônimo não vira identificação.
 * Devolve null sem módulo ou sem sítio com esse nome.
 */
export function getOccupationSitePhases(nomeBusca) {
  if (!ocupacaoBanco) return null;
  const alvo = ponto6SearchKey(nomeBusca);
  if (!alvo) return null;
  const sitio = ocupacaoBanco.sitios.find(
    (s) => ponto6SearchKey(s.nomeBusca) === alvo);
  if (!sitio) return null;
  const fases = (ocupacaoBanco.fasesBySitio.get(sitio.id) || [])
    .map((fase) => decodeFase(ocupacaoBanco, fase));
  return {
    nome: sitio.nomeExibicao || '',
    nomeAlt: sitio.nomeAltExibicao || '',
    fases,
    atribuicao: (ocupacaoBanco.resumo && ocupacaoBanco.resumo.atribuicao) || '',
    fonte: (ocupacaoBanco.resumo && ocupacaoBanco.resumo.fonte) || ''
  };
}

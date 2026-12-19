/**
 * Demografia Estimada (Item 43 do plano das 24 ferramentas,
 * 19/12/2026).
 *
 * População sempre em FAIXA LARGA (mínimo–médio–máximo), nunca
 * número único: área construída estimada (hectares, faixa declarada
 * por cidade/período) × densidade histórica ajustável (padrão
 * 150–400 hab/ha). Residentes permanentes separados de multidões
 * temporárias (festas de peregrinação, refugiados em cerco) por
 * fator editável. Quando o módulo OcupacaoArqueologica está
 * instalado, as fases do sítio com tamanho em hectares aparecem como
 * conferência — proximidade não é identificação, e a tela declara.
 *
 * Selo: Modelo, com método, faixa e incerteza sempre visíveis.
 * Áreas são ordens de grandeza da literatura arqueológica geral,
 * declaradas como faixa; não são medição do aparelho.
 */
import { ensureOccupationLoaded, getOccupationSitePhases } from './ponto6-bancos.js';

export const DEMOGRAPHY_CITIES = [
  {
    id: 'jerusalem', nome: 'Jerusalém', buscaOcupacao: 'Jerusalem',
    periodos: [
      { id: 'x-ac', rotulo: 'Século X a.C. (Davi/Salomão)', areaMinHa: 4, areaMaxHa: 12,
        nota: 'Cidade de Davi e colina do templo; extensão exata debatida.' },
      { id: 'viii-ac', rotulo: 'Século VIII a.C. (Ezequias)', areaMinHa: 40, areaMaxHa: 65,
        nota: 'Expansão para a colina ocidental com refugiados do norte; muro largo.' },
      { id: 'herodes', rotulo: 'Época de Herodes (séc. I a.C.–I d.C.)', areaMinHa: 80, areaMaxHa: 110,
        nota: 'Plataforma do templo ampliada e bairros novos; multidões de festa à parte.' }
    ]
  },
  {
    id: 'samaria', nome: 'Samaria', buscaOcupacao: 'Samaria',
    periodos: [
      { id: 'ix-ac', rotulo: 'Século IX a.C. (Onri/Acabe)', areaMinHa: 8, areaMaxHa: 15,
        nota: 'Capital do reino do norte sobre a colina.' },
      { id: 'herodes', rotulo: 'Sebaste de Herodes', areaMinHa: 25, areaMaxHa: 45,
        nota: 'Refundação herodiana com templo e rua de colunas.' }
    ]
  },
  {
    id: 'hazor', nome: 'Hazor', buscaOcupacao: 'Hazor',
    periodos: [
      { id: 'bronze', rotulo: 'Idade do Bronze (cidade baixa)', areaMinHa: 60, areaMaxHa: 85,
        nota: 'Uma das maiores cidades da região no Bronze Médio/Tardio.' },
      { id: 'ferro', rotulo: 'Idade do Ferro (só acrópole)', areaMinHa: 8, areaMaxHa: 14,
        nota: 'Ocupação reduzida à cidadela após a destruição.' }
    ]
  },
  {
    id: 'megido', nome: 'Megido', buscaOcupacao: 'Megiddo',
    periodos: [
      { id: 'x-ac', rotulo: 'Século X a.C.', areaMinHa: 6, areaMaxHa: 11,
        nota: 'Cidade fortificada no cruzamento das rotas do vale de Jezreel.' }
    ]
  },
  {
    id: 'laquis', nome: 'Laquis', buscaOcupacao: 'Lachish',
    periodos: [
      { id: 'viii-ac', rotulo: 'Século VIII a.C. (cerco de Senaqueribe)', areaMinHa: 7, areaMaxHa: 12,
        nota: 'Segunda cidade de Judá; rampa de cerco assíria preservada.' }
    ]
  },
  {
    id: 'hebron', nome: 'Hebrom', buscaOcupacao: 'Hebron',
    periodos: [
      { id: 'ferro', rotulo: 'Idade do Ferro', areaMinHa: 5, areaMaxHa: 10,
        nota: 'Cidade das montanhas de Judá; área construída incerta.' }
    ]
  },
  {
    id: 'jerico', nome: 'Jericó', buscaOcupacao: 'Jericho',
    periodos: [
      { id: 'bronze', rotulo: 'Idade do Bronze', areaMinHa: 4, areaMaxHa: 7,
        nota: 'Oásis junto à fonte; monte de ocupação compacto.' },
      { id: 'herodes', rotulo: 'Jericó de Herodes (palácios)', areaMinHa: 15, areaMaxHa: 30,
        nota: 'Palácios e plantações irrigadas no vale.' }
    ]
  },
  {
    id: 'cafarnaum', nome: 'Cafarnaum', buscaOcupacao: 'Capernaum',
    periodos: [
      { id: 'i-dc', rotulo: 'Século I d.C.', areaMinHa: 6, areaMaxHa: 10,
        nota: 'Aldeia de pescadores na margem norte do lago.' }
    ]
  }
];

/**
 * Faixa de população residente + multidão temporária.
 * Nunca devolve número único: mínimo, médio e máximo.
 */
export function estimatePopulation({
  areaMinHa, areaMaxHa,
  densityMin = 150, densityMax = 400,
  crowdFactor = 2
} = {}) {
  const aMin = Math.max(0, Number(areaMinHa) || 0);
  const aMax = Math.max(aMin, Number(areaMaxHa) || 0);
  const dMin = Math.max(1, Number(densityMin) || 150);
  const dMax = Math.max(dMin, Number(densityMax) || 400);
  const factor = Math.max(1, Number(crowdFactor) || 1);
  const residentes = {
    min: Math.round(aMin * dMin),
    medio: Math.round(((aMin + aMax) / 2) * ((dMin + dMax) / 2)),
    max: Math.round(aMax * dMax)
  };
  return {
    residentes,
    multidao: {
      min: Math.round(residentes.min * factor),
      medio: Math.round(residentes.medio * factor),
      max: Math.round(residentes.max * factor)
    },
    premissas: { areaMinHa: aMin, areaMaxHa: aMax, densityMin: dMin, densityMax: dMax, crowdFactor: factor }
  };
}

/** Fases do sítio no OcupacaoArqueologica (conferência, quando houver). */
export async function getCityOccupationPhases(city) {
  if (!city || !city.buscaOcupacao) return null;
  const ready = await ensureOccupationLoaded();
  if (!ready) return null;
  return getOccupationSitePhases(city.buscaOcupacao);
}

/**
 * Motor do Dinheiro e Poder de Compra (Item 46 do plano das 24
 * ferramentas, 19/12/2026).
 *
 * Nunca converte para real/dólar: poder de compra da época, em
 * faixa — dias de diarista, trigo, pão, animais, tributo. Relações
 * entre unidades e pesos são Fato (documentados); o que a quantia
 * comprava é Modelo com premissas visíveis. Foto só de exemplar
 * real com imagem liberada no MoedasFotosMuseus; sem foto, declara.
 */
import { moedasBusca, moedaExemplares } from './fontes-novas-service.js';

export const MONEY_UNITS = [
  {
    id: 'leptao', nome: 'Leptão', sistema: 'Judaico (bronze)',
    periodo: 'séc. II a.C.–I d.C.', ondeCirculava: 'Judeia/Galileia',
    peso: 'bronze, cerca de 1–2 g', relacao: '2 leptões = 1 quadrante (Mc 12:42)',
    diasMin: 1 / 128, diasMax: 1 / 64,
    nota: 'Menor moeda em circulação; a oferta da viúva eram dois leptões — quase nada em compra, tudo em proporção.',
    buscaFoto: 'leptão', passagens: [[41, 12, 42], [42, 21, 2]]
  },
  {
    id: 'quadrante', nome: 'Quadrante', sistema: 'Romano (bronze)',
    periodo: 'séc. I d.C.', ondeCirculava: 'Império romano',
    peso: 'bronze, cerca de 3 g', relacao: '64 quadrantes = 1 denário; 2 leptões = 1 quadrante',
    diasMin: 1 / 64, diasMax: 1 / 64,
    nota: '“Não sairás dali até pagares o último quadrante” (Mt 5:26): a menor dívida cobrável.',
    buscaFoto: 'quadrante', passagens: [[40, 5, 26]]
  },
  {
    id: 'denario', nome: 'Denário', sistema: 'Romano (prata)',
    periodo: 'séc. III a.C.–III d.C.', ondeCirculava: 'Império romano inteiro',
    peso: 'prata, cerca de 3,9 g (séc. I)', relacao: '1 denário = diária do trabalhador (Mt 20:2); 25 denários = 1 áureo de ouro',
    diasMin: 1, diasMax: 1,
    nota: 'A moeda do tributo a César (Mt 22:19) e da parábola dos trabalhadores: um dia de trabalho braçal.',
    buscaFoto: 'denário', passagens: [[40, 20, 2], [43, 12, 5]]
  },
  {
    id: 'dracma', nome: 'Dracma', sistema: 'Grego (prata)',
    periodo: 'séc. VI a.C.–I d.C.', ondeCirculava: 'Mundo grego e oriente helenístico',
    peso: 'prata, cerca de 4,3 g (padrão ático)', relacao: '1 dracma ≈ 1 denário em compra; 100 dracmas = 1 mina',
    diasMin: 0.8, diasMax: 1.2,
    nota: 'A dracma perdida de Lc 15:8 valia cerca de um dia de trabalho — por isso a busca com lamparina.',
    buscaFoto: 'dracma', passagens: [[42, 15, 8]]
  },
  {
    id: 'didracma', nome: 'Didracma (meio siclo)', sistema: 'Grego/judaico (prata)',
    periodo: 'séc. V a.C.–I d.C.', ondeCirculava: 'Judeia e diáspora',
    peso: 'prata, cerca de 6,5–7 g', relacao: '2 dracmas; imposto anual do templo por homem adulto (Mt 17:24)',
    diasMin: 1.6, diasMax: 2.4,
    nota: 'O tributo do templo: a moeda na boca do peixe pagava por dois (Mt 17:27).',
    buscaFoto: 'didracma', passagens: [[40, 17, 24]]
  },
  {
    id: 'siclo', nome: 'Siclo / tetradracma', sistema: 'Fenícia/Judeia (prata)',
    periodo: 'séc. V a.C.–I d.C.', ondeCirculava: 'Levante e comércio mediterrâneo',
    peso: 'prata, cerca de 11,4 g (padrão judaico) a 14 g (Tiro)', relacao: '4 dracmas; no AT, peso de prata de cerca de 11,4 g',
    diasMin: 3.2, diasMax: 4.8,
    nota: 'As 30 peças de prata de Mt 26:15, se siclos/tetradracmas, valem cerca de 120 dias de diarista.',
    buscaFoto: 'tetradracma', passagens: [[40, 26, 15], [2, 30, 13]]
  },
  {
    id: 'estater', nome: 'Estáter', sistema: 'Grego (prata/ouro)',
    periodo: 'séc. VI a.C.–I d.C.', ondeCirculava: 'Mundo grego',
    peso: 'prata, cerca de 8,6 g (2 dracmas) conforme a cidade', relacao: '2 dracmas (padrão comum); em Mt 17:27 paga o didracma de dois',
    diasMin: 1.6, diasMax: 2.4,
    nota: 'O peso variava por cidade emissora; a faixa acima segue o padrão de duas dracmas.',
    buscaFoto: 'stater', passagens: [[40, 17, 27]]
  },
  {
    id: 'mina', nome: 'Mina', sistema: 'Grego/hebraico (peso e conta)',
    periodo: 'AT–NT', ondeCirculava: 'Unidade de conta/peso, raramente moeda cunhada',
    peso: 'cerca de 570 g de prata (AT, 50 siclos)', relacao: '100 dracmas/denários (NT); 50 siclos (AT)',
    diasMin: 80, diasMax: 120,
    nota: 'Na parábola das minas (Lc 19), cada servo recebe cerca de 3–4 meses de diária.',
    buscaFoto: '', passagens: [[42, 19, 13]]
  },
  {
    id: 'talento', nome: 'Talento', sistema: 'Grego/hebraico (peso e conta)',
    periodo: 'AT–NT', ondeCirculava: 'Unidade de conta/peso de tesouros e tributos',
    peso: 'cerca de 34 kg de prata (AT, 3.000 siclos)', relacao: '60 minas = 6.000 denários/dracmas (NT)',
    diasMin: 4800, diasMax: 7200,
    nota: 'Um talento ≈ 20 anos de diária; os 10.000 talentos de Mt 18:24 são dívida impagável de propósito.',
    buscaFoto: '', passagens: [[40, 18, 24], [40, 25, 15]]
  }
];

export const MONEY_EXAMPLES = [
  { rotulo: 'Diária do trabalhador da vinha', quantia: 1, unidadeId: 'denario', passagens: [[40, 20, 2]] },
  { rotulo: 'Perfume de Maria (300 denários)', quantia: 300, unidadeId: 'denario', passagens: [[43, 12, 5]] },
  { rotulo: '30 peças de prata', quantia: 30, unidadeId: 'siclo', passagens: [[40, 26, 15]] },
  { rotulo: 'Dracma perdida', quantia: 1, unidadeId: 'dracma', passagens: [[42, 15, 8]] },
  { rotulo: 'Dois leptões da viúva', quantia: 2, unidadeId: 'leptao', passagens: [[41, 12, 42]] },
  { rotulo: 'Imposto do templo (por pessoa/ano)', quantia: 1, unidadeId: 'didracma', passagens: [[40, 17, 24]] },
  { rotulo: 'Dívida de 10.000 talentos', quantia: 10000, unidadeId: 'talento', passagens: [[40, 18, 24]] },
  { rotulo: 'Samaritano: 2 denários ao hospedeiro', quantia: 2, unidadeId: 'denario', passagens: [[42, 10, 35]] }
];

/**
 * Poder de compra em faixa. Premissas do modelo (declaradas na
 * tela): 1 dia de diarista compra trigoKgPorDia kg de trigo
 * (faixa usual 6–14 kg conforme preço local/ano) e pão em torno
 * de 1/10 a 1/5 da diária por pão comum.
 */
export function purchasingPower({ quantia, unidade, trigoKgPorDiaMin = 6, trigoKgPorDiaMax = 14 }) {
  const q = Math.max(0, Number(quantia) || 0);
  const dias = { min: q * unidade.diasMin, max: q * unidade.diasMax };
  return {
    dias,
    anosDiarista: { min: dias.min / 300, max: dias.max / 300 },
    trigoKg: { min: dias.min * trigoKgPorDiaMin, max: dias.max * trigoKgPorDiaMax },
    paes: { min: dias.min * 5, max: dias.max * 10 },
    ovelhas: { min: dias.min / 12, max: dias.max / 6 },
    pombas: { min: dias.min * 2, max: dias.max * 4 },
    premissas: { trigoKgPorDiaMin, trigoKgPorDiaMax }
  };
}

/**
 * Foto real de exemplar da denominação, só com imagem liberada.
 * Devolve null sem módulo/sem exemplar liberado — a tela declara
 * "sem foto real", nunca inventa imagem.
 */
export async function coinPhotoForUnit(unit) {
  if (!unit || !unit.buscaFoto) return null;
  const found = await moedasBusca(unit.buscaFoto, 8).catch(() => null);
  if (!found || !Array.isArray(found.moedas)) return null;
  for (const moeda of found.moedas) {
    if (!moeda.exemplaresComImagemLivre) continue;
    const exemplares = await moedaExemplares(moeda.id, 6).catch(() => null);
    const list = (exemplares && exemplares.exemplares) || [];
    const withImage = list.find((ex) => ex.imagemLiberada
      && (ex.anversoUrl || ex.reversoUrl || ex.imagemUrl));
    if (withImage) {
      return {
        url: withImage.anversoUrl || withImage.imagemUrl || withImage.reversoUrl,
        rotulo: moeda.rotuloPt || moeda.denominacaoPt || unit.nome,
        colecao: withImage.colecao || '',
        licenca: withImage.licencaColecao || '',
        pesoG: withImage.pesoG
      };
    }
  }
  return null;
}

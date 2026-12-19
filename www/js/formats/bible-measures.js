/**
 * Detector e conversor automático de Medidas Bíblicas para o leitor da Bíblia.
 * - Identifica medidas de comprimento, área, peso, volume, moedas e horários/vigílias
 *   nos versículos (em português, inglês e espanhol), interpretando quantidades em
 *   algarismos, frações, intervalos ("2 ou 3") e números por extenso (inclusive "e meio").
 * - Ajusta automaticamente o contexto AT vs. NT (ex.: Talento/Mina peso vs. moeda,
 *   Côvado real em Ezequiel 40–48, 3 vigílias hebraicas no AT vs. 4 romanas no NT).
 * - Renderiza o botão discreto no fim do versículo e o modal com a equivalência atual.
 */

import { openModalShell } from '../ui/nav-modal.js';
import { verseTagIconSvg, verseTagCountHtml } from './verse-tag-icons.js';

const MEASURES_STYLE_ID = 'bible-measures-inline-styles';

const WORD_NUMBERS = Object.freeze({
  meio: 0.5, meia: 0.5, medio: 0.5, media: 0.5, half: 0.5,
  um: 1, uma: 1, uno: 1, un: 1, one: 1,
  dois: 2, duas: 2, dos: 2, two: 2,
  tres: 3, three: 3,
  quatro: 4, cuatro: 4, four: 4,
  cinco: 5, five: 5,
  seis: 6, six: 6,
  sete: 7, siete: 7, seven: 7,
  oito: 8, ocho: 8, eight: 8,
  nove: 9, nueve: 9, nine: 9,
  dez: 10, diez: 10, ten: 10,
  onze: 11, once: 11, eleven: 11,
  doze: 12, doce: 12, twelve: 12,
  treze: 13, trece: 13, thirteen: 13,
  catorze: 14, quatorze: 14, catorce: 14, fourteen: 14,
  quinze: 15, quince: 15, fifteen: 15,
  dezesseis: 16, dezasseis: 16, dieciseis: 16, sixteen: 16,
  dezessete: 17, dezassete: 17, diecisiete: 17, seventeen: 17,
  dezoito: 18, dieciocho: 18, eighteen: 18,
  dezenove: 19, dezanove: 19, diecinueve: 19, nineteen: 19,
  vinte: 20, veinte: 20, twenty: 20,
  trinta: 30, treinta: 30, thirty: 30,
  quarenta: 40, cuarenta: 40, forty: 40,
  cinquenta: 50, cincuenta: 50, fifty: 50,
  sessenta: 60, sesenta: 60, sixty: 60,
  setenta: 70, seventy: 70,
  oitenta: 80, ochenta: 80, eighty: 80,
  noventa: 90, ninety: 90,
  cem: 100, cento: 100, cien: 100, ciento: 100,
  duzentos: 200, duzentas: 200, doscientos: 200, doscientas: 200,
  trezentos: 300, trezentas: 300, trescientos: 300, trescientas: 300,
  quatrocentos: 400, quatrocentas: 400, cuatrocientos: 400, cuatrocientas: 400,
  quinhentos: 500, quinhentas: 500, quinientos: 500, quinientas: 500,
  seiscentos: 600, seiscentas: 600, seiscientos: 600, seiscientas: 600,
  setecentos: 700, setecentas: 700, setecientos: 700, setecientas: 700,
  oitocentos: 800, oitocentas: 800, ochocientos: 800, ochocientas: 800,
  novecentos: 900, novecentas: 900, novecientos: 900, novecientas: 900
});

const MULT_WORDS = Object.freeze({
  hundred: 100,
  mil: 1000,
  thousand: 1000,
  milhao: 1000000,
  milhoes: 1000000,
  millon: 1000000,
  millones: 1000000,
  million: 1000000
});

const CONNECTOR_WORDS = new Set(['e', 'y', 'and']);
const RANGE_WORDS = new Set(['ou', 'or', 'o', 'a']);

const FORMATTERS = {
  length(meters) {
    if (meters >= 1000) {
      return `${(meters / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} km (${Math.round(meters).toLocaleString('pt-BR')} m)`;
    }
    if (meters >= 1) {
      return `${meters.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} m`;
    }
    return `${(meters * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} cm`;
  },
  area(sqm) {
    if (sqm >= 10000) {
      return `${(sqm / 10000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} hectares (${Math.round(sqm).toLocaleString('pt-BR')} m²)`;
    }
    return `${Math.round(sqm).toLocaleString('pt-BR')} m²`;
  },
  weight(grams) {
    if (grams >= 1000000) {
      return `${(grams / 1000000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} toneladas (${Math.round(grams / 1000).toLocaleString('pt-BR')} kg)`;
    }
    if (grams >= 1000) {
      return `${(grams / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} kg`;
    }
    return `${grams.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} g`;
  },
  volume(liters) {
    if (liters < 1) {
      return `${Math.round(liters * 1000).toLocaleString('pt-BR')} ml`;
    }
    return `${liters.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} litros`;
  },
  money(days) {
    if (days >= 300) {
      const years = days / 300;
      return `${days.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} dias de trabalho (≈ ${years.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} anos de salário)`;
    }
    if (days >= 1) {
      return `${days.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} dia(s) de trabalho`;
    }
    const mins = Math.max(1, Math.round(days * 12 * 60));
    return `${days.toLocaleString('pt-BR', { maximumFractionDigits: 3 })} de 1 dia (≈ ${mins} min de trabalho)`;
  }
};

const CATEGORY_LABELS = Object.freeze({
  length: 'Comprimento',
  area: 'Área',
  weight: 'Peso',
  volume: 'Volume',
  money: 'Moeda',
  time: 'Horário / Vigília'
});

const UNIT_DEFS = [
  // COMPRIMENTO
  {
    id: 'royal_cubit',
    category: 'length',
    name: 'Côvado real',
    factor: 0.52,
    unitModern: '52 cm',
    note: 'Um côvado comum mais um palmo menor (7 palmos menores); padrão arquitetônico de Ezequiel 40–48.',
    regex: /\bcovados?\s+rea(?:l|is)\b|\broyal\s+cubits?\b|\bcodos?\s+rea(?:l|les)\b/g
  },
  {
    id: 'cubit',
    category: 'length',
    name: 'Côvado comum (Ammah)',
    factor: 0.445,
    unitModern: '44,5 cm',
    note: 'Do cotovelo à ponta do dedo médio (no côvado real de Ezequiel equivale a ~52 cm).',
    regex: /\b(?:covados?|cubits?|codos?)\b/g,
    resolveDynamic({ book, chapter }) {
      if (book === 26 && chapter >= 40) {
        return {
          name: 'Côvado real (Ezequiel)',
          factor: 0.52,
          unitModern: '52 cm',
          note: 'Em Ezequiel 40–48 usa-se o côvado real (um côvado comum + 1 palmo menor ≈ 52 cm).'
        };
      }
      return null;
    }
  },
  {
    id: 'handbreadth',
    category: 'length',
    name: 'Palmo menor (Tefach)',
    factor: 0.074,
    unitModern: '7,4 cm',
    note: 'Largura de quatro dedos juntos (1/6 de côvado comum).',
    regex: /\bpalmos?\s+menores?\b|\bhandbreadths?\b|\bcuatro\s+dedos\b|\bquatro\s+dedos\b/g
  },
  {
    id: 'span',
    category: 'length',
    name: 'Palmo (Zeret)',
    factor: 0.222,
    unitModern: '22,2 cm',
    note: 'Distância do polegar ao dedo mínimo com a mão aberta (meio côvado).',
    regex: /\b(?:palmos?|spans?)\b/g
  },
  {
    id: 'fathom',
    category: 'length',
    name: 'Braça (Orgyia)',
    factor: 1.85,
    unitModern: '1,85 m',
    note: 'Medida náutica de profundidade (envergadura dos braços abertos).',
    regex: /\b(?:bracas?|fathoms?|brazas?)\b/g
  },
  {
    id: 'reed',
    category: 'length',
    name: 'Cana de medir (Qaneh)',
    factor: 3.12,
    unitModern: '3,12 m',
    note: 'Vara de medição equivalente a 6 côvados reais (Ez 40:5).',
    regex: /\bcanas?\s+de\s+medir\b|\bmeasuring\s+reeds?\b|\bcanas?\b|\breeds?\b/g,
    validate({ matchedNorm, book, hasQty }) {
      if (matchedNorm.includes('medir') || matchedNorm.includes('measuring')) return true;
      return Boolean(hasQty && (book === 26 || book === 66));
    }
  },
  {
    id: 'sabbath_day',
    category: 'length',
    name: 'Jornada de sábado',
    factor: 900,
    unitModern: '≈ 900 m',
    note: 'Distância máxima permitida no sábado pela tradição rabínica (≈ 2.000 côvados).',
    regex: /\b(?:jornada|caminho)\s+de\s+(?:um\s+)?sabado\b|\bsabbath\s+day'?s?\s+journey\b|\bcamino\s+de\s+un\s+dia\s+de\s+reposo\b/g
  },
  {
    id: 'day_journey',
    category: 'length',
    name: 'Jornada de 1 dia',
    factor: 30000,
    unitModern: '≈ 30 km',
    note: 'Caminhada média diária de viajantes ou caravanas a pé.',
    regex: /\b(?:jornada|caminho|viagem)\s+de\s+(?:[a-z0-9]+\s+)?dias?\b|\bday'?s?\s+journey\b|\bcamino\s+de\s+(?:[a-z0-9]+\s+)?dias?\b/g,
    extractInlineQty(matchedNorm) {
      const m = /(?:de\s+)([a-z0-9]+)\s+dias?$/.exec(matchedNorm);
      if (!m) return null;
      return parseSingleQuantityToken(m[1]);
    }
  },
  {
    id: 'stone_throw',
    category: 'length',
    name: 'Tiro de pedra',
    factor: 40,
    unitModern: '≈ 35–45 m',
    note: 'Distância informal equivalente ao arremesso manual de uma pedra (Lc 22:41).',
    regex: /\btiro\s+de\s+pedra\b|\bstone'?s?\s+throw\b|\btiro\s+de\s+piedra\b/g
  },
  {
    id: 'bowshot',
    category: 'length',
    name: 'Tiro de arco',
    factor: 150,
    unitModern: '≈ 150 m',
    note: 'Alcance aproximado de uma flecha disparada por arco (Gn 21:16).',
    regex: /\btiro\s+de\s+(?:arco|flecha)\b|\bbowshot\b|\btiro\s+de\s+arco\b/g
  },
  {
    id: 'stadia',
    category: 'length',
    name: 'Estádio (Stadion)',
    factor: 185,
    unitModern: '185 m',
    note: 'Medida greco-romana de distância (8 estádios = 1 milha romana ≈ 1,48 km).',
    regex: /\b(?:estadios?|stadia|stadions?|furlongs?)\b/g
  },
  {
    id: 'roman_mile',
    category: 'length',
    name: 'Milha romana (Milion)',
    factor: 1480,
    unitModern: '1,48 km',
    note: '1.000 passos duplos de um soldado romano (≈ 8 estádios).',
    regex: /\b(?:milhas?|miles?|millas?)\b/g
  },

  // ÁREA
  {
    id: 'yoke_acre',
    category: 'area',
    name: 'Jeira / Jugada de bois (Tsemed)',
    factor: 2500,
    unitModern: '≈ 2.500 m² (0,25 ha)',
    note: 'Área de terra arada por uma junta de bois em um dia de trabalho (Is 5:10; 1Sm 14:14).',
    regex: /\b(?:jeiras?|jugadas?|yugadas?|acres?)\b/g
  },

  // PESOS & MOEDAS COM CONTEXTO AT/NT
  {
    id: 'gerah',
    category: 'weight',
    name: 'Gera',
    factor: 0.57,
    unitModern: '0,57 g',
    note: 'Menor unidade de peso hebraica (1/20 de siclo).',
    regex: /\b(?:geras?|gerahs?)\b/g,
    validate({ hasQty, normText, start }) {
      if (hasQty) return true;
      const ctx = normText.slice(Math.max(0, start - 25), start + 35);
      return /\bsiclo|shekel|peso\b/.test(ctx);
    }
  },
  {
    id: 'beka',
    category: 'weight',
    name: 'Beca (Meio siclo)',
    factor: 5.7,
    unitModern: '5,7 g',
    note: 'Equivalente a meio siclo; imposto anual do santuário por homem adulto.',
    regex: /\b(?:becas?|bekas?|bekahs?)\b/g
  },
  {
    id: 'pim',
    category: 'weight',
    name: 'Pim (2/3 de siclo)',
    factor: 7.6,
    unitModern: '7,6 g',
    note: 'Peso equivalente a 2/3 de siclo de prata (1Sm 13:21).',
    regex: /\bpim\b/g
  },
  {
    id: 'shekel',
    category: 'weight',
    name: 'Siclo (Sheqel)',
    factor: 11.4,
    unitModern: '11,4 g',
    note: 'Peso padrão de prata ou ouro no Antigo Testamento (1 siclo de prata ≈ 4 dias de trabalho).',
    regex: /\b(?:siclos?|shekels?)\b/g
  },
  {
    id: 'silver_pieces',
    category: 'money',
    name: 'Moedas de prata (Siclos / Estáteres)',
    factor: 4,
    unitModern: '≈ 4 dias de trabalho (11,4–14 g prata)',
    note: 'No NT (Mt 26:15), cada peça de prata equivalia a um siclo/tetradracma (≈ 4 dias de salário).',
    regex: /\b(?:moedas|pecas)\s+de\s+prata\b|\bpieces\s+of\s+silver\b|\bpiezas\s+de\s+plata\b/g,
    validate({ hasQty }) {
      return hasQty;
    }
  },
  {
    id: 'roman_pound',
    category: 'weight',
    name: 'Libra romana (Litra)',
    factor: 327,
    unitModern: '327 g',
    note: 'Medida de peso usada no NT (ex.: perfume de nardo em Jo 12:3; mirra e aloés em Jo 19:39).',
    regex: /\b(?:libras?|litras?|arrateis|arratel)\b/g,
    validate({ hasQty, normText, start }) {
      if (hasQty) return true;
      const ctx = normText.slice(Math.max(0, start - 20), start + 35);
      return /\b(?:nardo|perfume|mirra|aloes|ouro|prata|peso|meia)\b/.test(ctx);
    }
  },
  {
    id: 'mina',
    category: 'weight',
    name: 'Mina',
    factor: 570,
    unitModern: '570 g (AT) / 100 dias (NT)',
    note: 'No AT equivale a 50 siclos (≈ 570 g); no NT equivale a 100 dracmas/dias de trabalho.',
    regex: /\bminas?\b/g,
    validate({ hasQty, normText, start }) {
      const ctx = normText.slice(Math.max(0, start - 30), start + 35);
      if (/\b(?:agua|ferro|cobre|ouro\s+na\s+terra|caverna)\b/.test(ctx)) return false;
      return hasQty || /\b(?:ouro|prata|siclos|negociai|ganhou|servo|dez|cinco)\b/.test(ctx);
    },
    resolveDynamic({ book }) {
      if (book >= 40) {
        return {
          category: 'money',
          name: 'Mina grega (NT)',
          factor: 100,
          unitModern: '100 dias de trabalho',
          note: 'No Novo Testamento, 1 mina equivalia a 100 dracmas/denários (≈ 3 a 4 meses de salário).'
        };
      }
      return {
        category: 'weight',
        name: 'Mina hebraica (AT — 50 siclos)',
        factor: 570,
        unitModern: '570 g',
        note: 'No Antigo Testamento equivalia a 50 siclos (ou 60 siclos ≈ 684 g em Ez 45:12).'
      };
    }
  },
  {
    id: 'talent',
    category: 'weight',
    name: 'Talento (Kikkar)',
    factor: 34200,
    unitModern: '34,2 kg (AT) / ~20 anos (NT)',
    note: 'Maior unidade de peso (3.000 siclos ≈ 34,2 kg); no NT equivale a 6.000 denários (~20 anos de trabalho).',
    regex: /\b(?:talentos?|talents?)\b/g,
    resolveDynamic({ book }) {
      if (book === 66) {
        return {
          category: 'weight',
          name: 'Talento (Peso — Apocalipse)',
          factor: 34200,
          unitModern: '≈ 34,2 kg',
          note: 'Pedras de granizo pesando cerca de 1 talento cada (Ap 16:21).'
        };
      }
      if (book >= 40) {
        return {
          category: 'money',
          name: 'Talento (NT — 6.000 denários)',
          factor: 6000,
          unitModern: '6.000 dias (~20 anos)',
          note: 'Equivalente a 6.000 dias de trabalho (≈ 20 anos de salário, ou ≈ 34,2 kg de prata).'
        };
      }
      return {
        category: 'weight',
        name: 'Talento (AT — 3.000 siclos)',
        factor: 34200,
        unitModern: '34,2 kg',
        note: 'Maior unidade de peso do Antigo Testamento (3.000 siclos de prata ou ouro).'
      };
    }
  },

  // VOLUMES
  {
    id: 'homer',
    category: 'volume',
    name: 'Hômer / Coro',
    factor: 220,
    unitModern: '220 litros',
    note: 'Carga de um jumento (10 efas ou 10 batos ≈ 220 litros).',
    regex: /\b(?:homeres?|homers?)\b/g
  },
  {
    id: 'cor',
    category: 'volume',
    name: 'Coro (Hômer)',
    factor: 220,
    unitModern: '220 litros',
    note: 'Medida de secos e líquidos equivalente a 10 efas/batos (Lc 16:7; 1Rs 4:22).',
    regex: /\bcoros?\b/g,
    validate({ hasQty, normText, start }) {
      const ctx = normText.slice(Math.max(0, start - 20), start + 42);
      if (/\b(?:canto|cantores|musica|louvor|anjos|vozes)\b/.test(ctx)) return false;
      return Boolean(
        hasQty ||
        /\b(?:trigo|cevada|azeite|farinha|vinho|oleo|flor\s+de\s+farinha|medidas)\b/.test(ctx)
      );
    }
  },
  {
    id: 'lethech',
    category: 'volume',
    name: 'Letec (Meio hômer)',
    factor: 110,
    unitModern: '110 litros',
    note: 'Equivalente a 5 efas (meio hômer); citado em Os 3:2.',
    regex: /\b(?:letecs?|leteques?|lethechs?)\b/g
  },
  {
    id: 'ephah',
    category: 'volume',
    name: 'Efa (Secos)',
    factor: 22,
    unitModern: '22 litros',
    note: 'Medida padrão de grãos e farinha (1/10 de hômer ≈ 22 litros).',
    regex: /\b(?:efas?|ephahs?)\b/g
  },
  {
    id: 'bath',
    category: 'volume',
    name: 'Bato (Líquidos)',
    factor: 22,
    unitModern: '22 litros',
    note: 'Medida de líquidos (azeite e vinho) com o mesmo volume da efa (Lc 16:6).',
    regex: /\bbatos?\b/g,
    validate({ hasQty, normText, start }) {
      const ctx = normText.slice(Math.max(0, start - 20), start + 35);
      return Boolean(hasQty || /\b(?:azeite|vinho|agua|oleo|mar|pia|tanque|efa)\b/.test(ctx));
    }
  },
  {
    id: 'metretes',
    category: 'volume',
    name: 'Metreta / Talha (NT)',
    factor: 39,
    unitModern: '39 litros',
    note: 'Medida grega de líquidos (em Jo 2:6 cada talha comportava 2 a 3 metretas ≈ 78 a 117 L).',
    regex: /\b(?:metretas?|metretes)\b/g
  },
  {
    id: 'modius',
    category: 'volume',
    name: 'Alqueire (Modios)',
    factor: 8.75,
    unitModern: '8,75 litros',
    note: 'Vasilha de madeira para medir grãos (Mt 5:15: "debaixo do alqueire").',
    regex: /\b(?:alqueires?|bushels?|modios?|almudes?)\b/g
  },
  {
    id: 'seah',
    category: 'volume',
    name: 'Seá / Medida (Secos)',
    factor: 7.3,
    unitModern: '7,3 litros',
    note: 'Equivalente a 1/3 de efa (3 medidas de farinha ≈ 22 litros — Gn 18:6; Mt 13:33).',
    regex: /\b(?:seas?|seahs?)\b|\bmedidas?\s+de\s+(?:flor\s+de\s+farinha|farinha|trigo|cevada)\b/g,
    validate({ matchedNorm, hasQty, normText, start }) {
      if (matchedNorm.startsWith('medida')) return true;
      const ctx = normText.slice(Math.max(0, start - 20), start + 35);
      return Boolean(hasQty || /\b(?:farinha|trigo|cevada|efa)\b/.test(ctx));
    }
  },
  {
    id: 'hin',
    category: 'volume',
    name: 'Him (Líquidos)',
    factor: 3.67,
    unitModern: '3,67 litros',
    note: 'Equivalente a 12 logues (1/6 de bato); usado para azeite e vinho nas ofertas.',
    regex: /\b(?:hins?|him)\b/g,
    validate({ matchedNorm, hasQty, normText, start }) {
      if (matchedNorm === 'him') {
        const ctx = normText.slice(Math.max(0, start - 25), start + 35);
        return Boolean(hasQty && /\b(?:azeite|vinho|oleo|terco|quarto|meio|sexto|oferta|libacao)\b/.test(ctx));
      }
      return true;
    }
  },
  {
    id: 'omer',
    category: 'volume',
    name: 'Ômer / Gômer (Secos)',
    factor: 2.2,
    unitModern: '2,2 litros',
    note: 'Porção diária de maná por pessoa no deserto (1/10 de efa).',
    regex: /\b(?:omeres?|omers?|gomeres?|gomers?|dizima\s+de\s+(?:um\s+)?efa)\b/g,
    validate({ matchedNorm, book }) {
      if (/^gomer/.test(matchedNorm) && book !== 2) return false;
      return true;
    }
  },
  {
    id: 'cab',
    category: 'volume',
    name: 'Cabo (Secos)',
    factor: 1.22,
    unitModern: '1,22 litros',
    note: 'Equivalente a 4 logues (citado no cerco de Samaria — 2Rs 6:25).',
    regex: /\b(?:quarto\s+de\s+(?:um\s+)?)?cabo\s+de\s+(?:esterco|sementes|gr[aã]os|trigo|cevada)\b/g,
    extractInlineQty(matchedNorm) {
      return matchedNorm.startsWith('quarto') ? 0.25 : null;
    }
  },
  {
    id: 'choinix',
    category: 'volume',
    name: 'Quênice / Medida diária (NT)',
    factor: 1.08,
    unitModern: '1,08 litros',
    note: 'Porção diária de trigo para um adulto (Ap 6:6: "uma medida de trigo por um denário").',
    regex: /\b(?:quenices?|choenix|choinix)\b/g
  },
  {
    id: 'log',
    category: 'volume',
    name: 'Logue (Líquidos)',
    factor: 0.31,
    unitModern: '310 ml',
    note: 'Pequena medida de azeite usada nos rituais de purificação (Lv 14:10).',
    regex: /\blogues?\b/g
  },

  // MOEDAS
  {
    id: 'daric',
    category: 'money',
    name: 'Darico de ouro persa',
    factor: 20,
    unitModern: '≈ 20 dias (8,4 g de ouro)',
    note: 'Moeda de ouro persa mencionada no pós-exílio (Ed 2:69; Ne 7:70; 1Cr 29:7).',
    regex: /\b(?:daricos?|darics?)\b/g
  },
  {
    id: 'stater',
    category: 'money',
    name: 'Estáter (Tetradracma)',
    factor: 4,
    unitModern: '4 dias de trabalho',
    note: 'Equivalente a 4 dracmas/denários (imposto do Templo para duas pessoas — Mt 17:27).',
    regex: /\b(?:estateres?|estater|staters?|tetradracmas?)\b/g
  },
  {
    id: 'didrachma',
    category: 'money',
    name: 'Didracma (Meio siclo)',
    factor: 2,
    unitModern: '2 dias de trabalho',
    note: 'Imposto anual do Templo cobrado de cada judeu adulto (Mt 17:24).',
    regex: /\b(?:didracmas?|didrachmas?)\b/g
  },
  {
    id: 'denarius',
    category: 'money',
    name: 'Denário / Dracma',
    factor: 1,
    unitModern: '1 dia de trabalho',
    note: 'Salário diário padrão de um trabalhador rural ou soldado no século I (≈ 3,8 g de prata).',
    regex: /\b(?:denarios?|denarii|denarius|dracmas?|drachmas?)\b/g
  },
  {
    id: 'assarion',
    category: 'money',
    name: 'Asse / Ceitil (Assarion)',
    factor: 0.0625,
    unitModern: '1/16 de denário',
    note: 'Moeda romana de cobre; dois pardais custavam um asse (Mt 10:29).',
    regex: /\b(?:asses?|ceitil|ceitis|assarions?|farthings?)\b/g
  },
  {
    id: 'quadrans',
    category: 'money',
    name: 'Quadrante (Quadrans)',
    factor: 0.0156,
    unitModern: '1/64 de denário',
    note: 'Moeda de bronze equivalente a 2 leptos (Mt 5:26; Mc 12:42).',
    regex: /\b(?:quadrantes?|quadrans)\b/g
  },
  {
    id: 'lepton',
    category: 'money',
    name: 'Lepto (Moedinha da viúva)',
    factor: 0.0078,
    unitModern: '1/128 de denário',
    note: 'Menor moeda de bronze em circulação na Judeia (Mc 12:42; Lc 21:2).',
    regex: /\b(?:leptos?|lepta|lepton|mites?)\b|\bduas\s+pequenas\s+moedas\b|\bduas\s+moedinhas\b/g,
    extractInlineQty(matchedNorm) {
      return matchedNorm.startsWith('duas ') ? 2 : null;
    }
  }
];

const HOUR_ORDINAL_MAP = Object.freeze({
  primeira: 1, '1': 1, '1a': 1, first: 1, primera: 1,
  segunda: 2, '2': 2, '2a': 2, second: 2,
  terceira: 3, '3': 3, '3a': 3, third: 3, tercera: 3,
  quarta: 4, '4': 4, '4a': 4, fourth: 4, cuarta: 4,
  quinta: 5, '5': 5, '5a': 5, fifth: 5,
  sexta: 6, '6': 6, '6a': 6, sixth: 6,
  setima: 7, '7': 7, '7a': 7, seventh: 7, septima: 7,
  oitava: 8, '8': 8, '8a': 8, eighth: 8, octava: 8,
  nona: 9, '9': 9, '9a': 9, ninth: 9, novena: 9,
  decima: 10, '10': 10, '10a': 10, tenth: 10,
  undecima: 11, '11': 11, '11a': 11, eleventh: 11,
  duodecima: 12, '12': 12, '12a': 12, twelfth: 12
});

const HOUR_NOTES = Object.freeze({
  1: 'Início do dia judaico após o nascer do sol (Mt 20:1).',
  3: 'Hora do sacrifício da manhã, crucificação (Mc 15:25) e Pentecostes (At 2:15).',
  6: 'Meio-dia; Jesus no poço de Sicar (Jo 4:6) e trevas sobre a terra na cruz (Mt 27:45).',
  7: 'Início da tarde (Jo 4:52 — cura do filho do oficial do rei).',
  9: 'Hora da oração e do sacrifício da tarde; morte de Jesus (Mc 15:34; At 3:1).',
  10: 'Fim da tarde (Jo 1:39 — primeiros discípulos permanecem com Jesus).',
  11: 'Última hora antes do pôr do sol (Mt 20:6 — trabalhadores da última hora).'
});

const RE_BIBLICAL_HOUR = /\b(?:(?:(primeira|segunda|terceira|quarta|quinta|sexta|setima|oitava|nona|decima\s+primeira|decima\s+segunda|decima|undecima|duodecima|1a|2a|3a|4a|5a|6a|7a|8a|9a|10a|11a|12a|first|third|sixth|seventh|ninth|tenth|eleventh|primera|tercera|cuarta|septima|novena)\s+hora)|(?:hora\s+(primeira|segunda|terceira|quarta|quinta|sexta|setima|oitava|nona|decima\s+primeira|decima\s+segunda|decima|undecima|duodecima))|(?:(first|third|sixth|seventh|ninth|tenth|eleventh)\s+hour))\b/g;

const RE_BIBLICAL_WATCH = /\b(?:(primeira|segunda|terceira|quarta|1a|2a|3a|4a|first|second|third|fourth|primera|tercera|cuarta)\s+(?:vigilia|watch)|vigilia\s+(?:da\s+manha|media|da\s+meia-noite)|cantar\s+do\s+galo)\b/g;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function toAsciiSameLength(str) {
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    const code = ch.charCodeAt(0);
    if (code < 128) {
      out += ch.toLowerCase();
    } else {
      const base = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      out += (base.length === 1 ? base : ' ').toLowerCase();
    }
  }
  return out;
}

function extractCleanVerseTextForMeasures(verseObj) {
  if (!verseObj) return '';
  const rawHtml = String(verseObj.html || verseObj.text || '').trim();
  if (!rawHtml) return '';

  let cleaned = rawHtml
    .replace(/<button\b[^>]*class="[^"]*v-fn-btn[^"]*"[^>]*>[\s\S]*?<\/button>/gi, ' ')
    .replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, ' ')
    .replace(/<(?:span|a|button)\b[^>]*\bdata-(?:strong|morph|ln|bdb|twot|gk|hgk)\b[^>]*>[\s\S]*?<\/(?:span|a|button)>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(?:p|div|li|span)>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/½/g, ' 0.5 ')
    .replace(/¼/g, ' 0.25 ')
    .replace(/¾/g, ' 0.75 ')
    .replace(/\s+/g, ' ')
    .trim();

  return cleaned;
}

function parseNumericLiteral(token) {
  const clean = String(token || '').trim();
  if (!clean) return null;

  const fracMatch = /^(\d+)\/(\d+)$/.exec(clean);
  if (fracMatch) {
    const den = Number(fracMatch[2]);
    return den > 0 ? Number(fracMatch[1]) / den : null;
  }

  if (/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(clean)) {
    const v = Number(clean.replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(v) ? v : null;
  }

  if (/^\d+(?:[.,]\d+)?$/.test(clean)) {
    const v = Number(clean.replace(',', '.'));
    return Number.isFinite(v) ? v : null;
  }

  return null;
}

function parseSingleQuantityToken(tok) {
  const clean = String(tok || '').trim().toLowerCase();
  if (!clean) return null;
  const num = parseNumericLiteral(clean);
  if (num !== null) return num;
  if (WORD_NUMBERS[clean] !== undefined) return WORD_NUMBERS[clean];
  if (MULT_WORDS[clean] !== undefined) return MULT_WORDS[clean];
  return null;
}

function evaluateNumberTokens(tokens) {
  if (!tokens.length) return null;
  let total = 0;
  let current = 0;
  let hasAny = false;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (CONNECTOR_WORDS.has(tok)) continue;

    const lit = parseNumericLiteral(tok);
    if (lit !== null) {
      current += lit;
      hasAny = true;
      continue;
    }

    if (WORD_NUMBERS[tok] !== undefined) {
      current += WORD_NUMBERS[tok];
      hasAny = true;
      continue;
    }

    if (MULT_WORDS[tok] !== undefined) {
      const m = MULT_WORDS[tok];
      if (m === 100) {
        current = (current || 1) * 100;
      } else {
        total += (current || 1) * m;
        current = 0;
      }
      hasAny = true;
    }
  }

  if (!hasAny) return null;
  const result = total + current;
  return result > 0 ? result : null;
}

function isQtyToken(tok) {
  return (
    parseNumericLiteral(tok) !== null ||
    WORD_NUMBERS[tok] !== undefined ||
    MULT_WORDS[tok] !== undefined
  );
}

/**
 * Extrai a quantidade que antecede (e opcionalmente "e meio" logo após) uma medida.
 */
function extractQuantityAroundMatch(normText, matchStart, matchEnd) {
  const beforeSlice = normText.slice(Math.max(0, matchStart - 75), matchStart);
  const stopIdx = Math.max(
    beforeSlice.lastIndexOf('.'),
    beforeSlice.lastIndexOf(';'),
    beforeSlice.lastIndexOf(':'),
    beforeSlice.lastIndexOf('!'),
    beforeSlice.lastIndexOf('?'),
    beforeSlice.lastIndexOf('\n')
  );
  const tail = (stopIdx >= 0 ? beforeSlice.slice(stopIdx + 1) : beforeSlice).trim();

  // Detecta frações explícitas logo antes da unidade: "terça parte de um", "quarta parte de", "décima parte de"
  let fractionMult = 1;
  let cleanedTail = tail;
  if (/\b(?:terca\s+parte|um\s+terco)\s+de(?:\s+um|\s+uma)?$/.test(cleanedTail)) {
    fractionMult = 1 / 3;
    cleanedTail = cleanedTail.replace(/\b(?:terca\s+parte|um\s+terco)\s+de(?:\s+um|\s+uma)?$/, '').trim();
  } else if (/\b(?:quarta\s+parte|um\s+quarto)\s+de(?:\s+um|\s+uma)?$/.test(cleanedTail)) {
    fractionMult = 0.25;
    cleanedTail = cleanedTail.replace(/\b(?:quarta\s+parte|um\s+quarto)\s+de(?:\s+um|\s+uma)?$/, '').trim();
  } else if (/\b(?:decima\s+parte|uma\s+decima)\s+de(?:\s+um|\s+uma)?$/.test(cleanedTail)) {
    fractionMult = 0.1;
    cleanedTail = cleanedTail.replace(/\b(?:decima\s+parte|uma\s+decima)\s+de(?:\s+um|\s+uma)?$/, '').trim();
  }

  // Remove preposição final solta ("de", "of") caso esteja imediatamente antes da unidade
  cleanedTail = cleanedTail.replace(/\b(?:de|of)$/, '').trim();

  const rawWords = cleanedTail
    .replace(/[,()]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  // Coleta tokens numéricos de trás para frente (suportando intervalos "dois ou tres", "2 a 3")
  const collected = [];
  let rangeSplitPos = -1;

  for (let i = rawWords.length - 1; i >= 0; i--) {
    const w = rawWords[i];
    if (isQtyToken(w)) {
      collected.unshift(w);
      continue;
    }
    if (CONNECTOR_WORDS.has(w) && collected.length > 0 && i > 0 && isQtyToken(rawWords[i - 1])) {
      collected.unshift(w);
      continue;
    }
    if (RANGE_WORDS.has(w) && rangeSplitPos < 0 && collected.length > 0 && i > 0 && isQtyToken(rawWords[i - 1])) {
      collected.unshift('__RANGE__');
      rangeSplitPos = 0;
      continue;
    }
    break;
  }

  let qty = null;
  let qtyMax = null;

  if (collected.includes('__RANGE__')) {
    const rIdx = collected.indexOf('__RANGE__');
    const leftVal = evaluateNumberTokens(collected.slice(0, rIdx));
    const rightVal = evaluateNumberTokens(collected.slice(rIdx + 1));
    if (leftVal !== null && rightVal !== null && rightVal > leftVal) {
      qty = leftVal;
      qtyMax = rightVal;
    } else {
      qty = rightVal ?? leftVal;
    }
  } else if (collected.length > 0) {
    qty = evaluateNumberTokens(collected);
  }

  // Verifica sufixo "e meio" / "e meia" / "and a half" logo após a unidade (ex.: "dois côvados e meio")
  const afterSlice = normText.slice(matchEnd, Math.min(normText.length, matchEnd + 24));
  const trailingHalfMatch = /^\s+(?:e\s+mei[oa]|y\s+medi[oa]|and\s+a\s+half)\b/.exec(afterSlice);
  let extraEndChars = 0;
  if (trailingHalfMatch) {
    qty = (qty !== null ? qty : 1) + 0.5;
    extraEndChars = trailingHalfMatch[0].length;
  }

  if (fractionMult !== 1) {
    qty = (qty !== null ? qty : 1) * fractionMult;
  }

  const hasQty = qty !== null;
  return {
    qty: hasQty ? qty : 1,
    qtyMax,
    hasQty,
    extraEndChars
  };
}

function formatConvertedValue(category, qty, qtyMax = null, factor = 1) {
  const fmt = FORMATTERS[category];
  if (!fmt) return '';
  if (qtyMax !== null && qtyMax > qty) {
    return `${fmt(qty * factor)} a ${fmt(qtyMax * factor)}`;
  }
  return fmt(qty * factor);
}

function formatQuantityLabel(qty, qtyMax = null) {
  const fmtNum = (n) => Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  if (qtyMax !== null && qtyMax > qty) {
    return `${fmtNum(qty)} a ${fmtNum(qtyMax)}`;
  }
  return fmtNum(qty);
}

function detectTimeHits(plainText, normText, book) {
  const hits = [];

  RE_BIBLICAL_HOUR.lastIndex = 0;
  let m;
  while ((m = RE_BIBLICAL_HOUR.exec(normText)) !== null) {
    const rawOrd = (m[1] || m[2] || m[3] || '').replace(/\s+/g, ' ').trim();
    let hourNum = 0;
    if (rawOrd === 'decima primeira') hourNum = 11;
    else if (rawOrd === 'decima segunda') hourNum = 12;
    else hourNum = HOUR_ORDINAL_MAP[rawOrd] || 0;
    if (hourNum < 1 || hourNum > 12) continue;

    const clockHour = (6 + hourNum) % 24;
    const modernClock = hourNum === 1
      ? '06:00 – 07:00'
      : `≈ ${String(clockHour).padStart(2, '0')}:00${clockHour === 12 ? ' (Meio-dia)' : ''}`;

    hits.push({
      id: `hour_${hourNum}`,
      category: 'time',
      categoryLabel: CATEGORY_LABELS.time,
      unitName: `${hourNum}ª hora bíblica`,
      matchedText: plainText.slice(m.index, m.index + m[0].length).trim(),
      start: m.index,
      end: m.index + m[0].length,
      qty: 1,
      qtyMax: null,
      hasQty: false,
      factor: 0,
      unitModern: modernClock,
      modernValue: modernClock,
      note: HOUR_NOTES[hourNum] || 'Horário contado a partir do nascer do sol (≈ 06:00).'
    });
  }

  RE_BIBLICAL_WATCH.lastIndex = 0;
  while ((m = RE_BIBLICAL_WATCH.exec(normText)) !== null) {
    const phrase = m[0];
    const ord = m[1] ? HOUR_ORDINAL_MAP[m[1]] || 0 : 0;
    const isNT = Number(book) >= 40;

    let label = 'Vigília noturna';
    let modern = '18:00 – 06:00';
    let note = '';

    if (phrase.includes('cantar do galo')) {
      label = '3ª vigília romana (Cantar do galo)';
      modern = '00:00 – 03:00';
      note = 'Terceira vigília da noite no sistema romano do NT (Mc 13:35; 14:30).';
    } else if (phrase.includes('manha')) {
      label = isNT ? '4ª vigília romana (Manhã)' : 'Vigília da manhã (AT)';
      modern = isNT ? '03:00 – 06:00' : '02:00 – 06:00';
      note = isNT ? 'Última vigília da noite no NT (4 vigílias).' : 'Última das 3 vigílias hebraicas da noite (Êx 14:24).';
    } else if (phrase.includes('media')) {
      label = 'Vigília média (AT)';
      modern = '22:00 – 02:00';
      note = 'Segunda das 3 vigílias hebraicas da noite (Jz 7:19).';
    } else if (phrase.includes('meia-noite')) {
      label = '2ª vigília romana (Meia-noite)';
      modern = '21:00 – 00:00';
      note = 'Segunda vigília da noite no sistema romano (Lc 12:38).';
    } else if (isNT) {
      const ntMap = {
        1: ['1ª vigília romana (Tarde)', '18:00 – 21:00', 'Início da noite após o pôr do sol (Mc 13:35).'],
        2: ['2ª vigília romana (Meia-noite)', '21:00 – 00:00', 'Segunda vigília da noite no sistema romano (Lc 12:38).'],
        3: ['3ª vigília romana (Cantar do galo)', '00:00 – 03:00', 'Terceira vigília da noite no sistema romano (Mc 13:35).'],
        4: ['4ª vigília romana (Manhã)', '03:00 – 06:00', 'Última vigília antes do amanhecer (Mt 14:25).']
      };
      const pick = ntMap[ord] || ntMap[1];
      label = pick[0];
      modern = pick[1];
      note = pick[2];
    } else {
      const atMap = {
        1: ['1ª vigília hebraica (AT)', '18:00 – 22:00', 'Princípio das vigílias da noite no AT (Lm 2:19).'],
        2: ['Vigília média (AT)', '22:00 – 02:00', 'Segunda das 3 vigílias da noite no AT (Jz 7:19).'],
        3: ['Vigília da manhã (AT)', '02:00 – 06:00', 'Última das 3 vigílias da noite no AT (Êx 14:24).']
      };
      const pick = atMap[ord] || atMap[1];
      label = pick[0];
      modern = pick[1];
      note = pick[2];
    }

    hits.push({
      id: `watch_${ord || phrase}`,
      category: 'time',
      categoryLabel: CATEGORY_LABELS.time,
      unitName: label,
      matchedText: plainText.slice(m.index, m.index + m[0].length).trim(),
      start: m.index,
      end: m.index + m[0].length,
      qty: 1,
      qtyMax: null,
      hasQty: false,
      factor: 0,
      unitModern: modern,
      modernValue: modern,
      note
    });
  }

  return hits;
}

export function detectMeasuresInVerse(verseObj, { book = 0, chapter = 0 } = {}) {
  const plainText = extractCleanVerseTextForMeasures(verseObj);
  if (!plainText || plainText.length < 4) return [];

  const normText = toAsciiSameLength(plainText);
  const rawHits = [];
  const bNum = Number(book || (verseObj && verseObj.book)) || 0;
  const cNum = Number(chapter || (verseObj && verseObj.chapter)) || 0;

  for (const def of UNIT_DEFS) {
    def.regex.lastIndex = 0;
    let match;
    while ((match = def.regex.exec(normText)) !== null) {
      const start = match.index;
      const baseEnd = start + match[0].length;
      const matchedNorm = match[0];

      const qtyInfo = extractQuantityAroundMatch(normText, start, baseEnd);
      if (typeof def.extractInlineQty === 'function') {
        const inlineQ = def.extractInlineQty(matchedNorm);
        if (inlineQ !== null && inlineQ > 0) {
          qtyInfo.qty = inlineQ;
          qtyInfo.qtyMax = null;
          qtyInfo.hasQty = true;
        }
      }

      if (typeof def.validate === 'function') {
        const ok = def.validate({
          matchedNorm,
          normText,
          start,
          end: baseEnd,
          book: bNum,
          chapter: cNum,
          hasQty: qtyInfo.hasQty
        });
        if (!ok) continue;
      }

      const dyn = typeof def.resolveDynamic === 'function'
        ? def.resolveDynamic({ book: bNum, chapter: cNum })
        : null;

      const category = (dyn && dyn.category) || def.category;
      const unitName = (dyn && dyn.name) || def.name;
      const factor = (dyn && dyn.factor) || def.factor;
      const unitModern = (dyn && dyn.unitModern) || def.unitModern;
      const note = (dyn && dyn.note) || def.note;

      const fullEnd = baseEnd + qtyInfo.extraEndChars;
      const excerptStart = Math.max(0, start - 22);
      const excerptEnd = Math.min(plainText.length, fullEnd + 16);
      const excerpt = plainText.slice(excerptStart, excerptEnd).trim();

      rawHits.push({
        id: def.id,
        category,
        categoryLabel: CATEGORY_LABELS[category] || 'Medida',
        unitName,
        matchedText: plainText.slice(start, fullEnd).trim(),
        excerpt,
        start,
        end: fullEnd,
        qty: qtyInfo.qty,
        qtyMax: qtyInfo.qtyMax,
        hasQty: qtyInfo.hasQty,
        factor,
        unitModern,
        modernValue: formatConvertedValue(category, qtyInfo.qty, qtyInfo.qtyMax, factor),
        note
      });
    }
  }

  for (const th of detectTimeHits(plainText, normText, bNum)) {
    rawHits.push(th);
  }

  if (!rawHits.length) return [];

  // Remove sobreposições mantendo a correspondência mais específica (maior extensão)
  rawHits.sort((a, b) => (a.start - b.start) || ((b.end - b.start) - (a.end - a.start)));
  const resolved = [];
  for (const hit of rawHits) {
    const overlaps = resolved.some((prev) => hit.start < prev.end && hit.end > prev.start);
    if (!overlaps) {
      resolved.push(hit);
    }
  }
  return resolved;
}

export function detectMeasuresInChapter(verses, bookId = 0, chapterNum = 0) {
  const map = new Map();
  if (!Array.isArray(verses) || !verses.length) return map;

  for (const v of verses) {
    if (!v || !v.verse) continue;
    const hits = detectMeasuresInVerse(v, {
      book: bookId || v.book || 0,
      chapter: chapterNum || v.chapter || 0
    });
    if (hits.length) {
      map.set(Number(v.verse), hits);
    }
  }
  return map;
}

export function ensureBibleMeasuresStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(MEASURES_STYLE_ID)) return;

  const style = document.createElement('style');
  style.id = MEASURES_STYLE_ID;
  style.textContent = `
    .verse-measure-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 3px;
      height: 24px;
      min-width: 24px;
      padding: 0 5px;
      margin-left: 4px;
      vertical-align: middle;
      border-radius: 6px;
      border: 1px solid rgba(180, 110, 30, 0.34);
      background: rgba(180, 110, 30, 0.11);
      color: #8c5214;
      font-family: var(--font-ui, system-ui, sans-serif);
      font-size: 11px;
      font-weight: 700;
      line-height: 1;
      cursor: pointer;
      touch-action: manipulation;
    }
    .verse-measure-btn svg {
      width: 13px;
      height: 13px;
      display: block;
    }
    .verse-measure-btn:active {
      opacity: 0.72;
      transform: scale(0.96);
    }
    [data-theme="dark"] .verse-measure-btn {
      border-color: rgba(245, 184, 92, 0.38);
      background: rgba(245, 184, 92, 0.15);
      color: #f6c478;
    }
    .hide-verse-badges .verse-measure-btn {
      display: none !important;
    }
    .bm-modal-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .bm-sum-banner {
      padding: 10px 12px;
      border-radius: 10px;
      border: 1.5px solid var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.1));
      font-size: 13.5px;
      line-height: 1.45;
    }
    .bm-card {
      padding: 12px 13px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-surface, #fbf9f4);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .bm-card-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .bm-cat-tag {
      display: inline-flex;
      align-items: center;
      padding: 2px 7px;
      border-radius: 6px;
      background: var(--bg-app, #f5f1e8);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      color: var(--text-muted, #5d646d);
    }
    .bm-unit-name {
      font-size: 14.5px;
      font-weight: 700;
      color: var(--text-main, #1f2328);
    }
    .bm-value-box {
      padding: 9px 11px;
      border-radius: 8px;
      background: var(--accent-soft, rgba(39, 76, 119, 0.09));
      border: 1px solid rgba(39, 76, 119, 0.24);
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .bm-value-expr {
      font-size: 12px;
      color: var(--text-muted, #5d646d);
      font-weight: 600;
    }
    .bm-value-modern {
      font-size: 18px;
      font-weight: 800;
      color: var(--accent, #274c77);
      line-height: 1.25;
    }
    .bm-calc-row {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      margin-top: 2px;
      font-size: 12.2px;
      color: var(--text-muted, #5d646d);
    }
    .bm-qty-input {
      width: 82px;
      min-height: 30px;
      padding: 3px 8px;
      border-radius: 7px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 13px;
      font-weight: 700;
    }
    .bm-note {
      font-size: 12.6px;
      line-height: 1.45;
      color: var(--text-muted, #5d646d);
    }
    .bm-quote {
      font-size: 12px;
      color: var(--text-muted, #5d646d);
      font-style: italic;
    }
  `;
  document.head.appendChild(style);
}

export function buildVerseMeasureBtnHtml(verseNum, hits) {
  if (!Array.isArray(hits) || !hits.length) return '';

  const preview = hits
    .slice(0, 3)
    .map((h) => `${h.hasQty ? `${formatQuantityLabel(h.qty, h.qtyMax)} ` : ''}${h.unitName} (≈ ${h.modernValue})`)
    .join(' • ');
  const safeTitle = escapeHtml(`Medidas bíblicas: ${preview}`);
  return (
    `<button type="button" class="verse-measure-btn" data-measure-verse="${Number(verseNum)}" data-tag-label="Medidas" data-tag-count="${hits.length}" title="${safeTitle}" aria-label="${safeTitle}">` +
      verseTagIconSvg('measures') +
      verseTagCountHtml(hits.length) +
    '</button>'
  );
}

/**
 * Abre o modal exibindo todas as medidas bíblicas detectadas no versículo
 * convertidas para as medidas atuais, com ajuste rápido de quantidade.
 */
export function openVerseMeasuresModal({
  refLabel = '',
  hits = []
} = {}) {
  ensureBibleMeasuresStyles();
  if (!Array.isArray(hits) || !hits.length) return;

  const modal = openModalShell({
    title: refLabel ? `Medidas Bíblicas — ${refLabel}` : 'Medidas Bíblicas'
  });
  if (!modal || !modal.body) return;

  // Se houver medidas compostas da mesma categoria (ex.: "6 côvados e 1 palmo"), calcula a soma combinada
  let combinedHtml = '';
  const lengthHits = hits.filter((h) => h.category === 'length' && h.factor > 0 && h.qtyMax === null);
  if (lengthHits.length === 2 && lengthHits[0].id !== lengthHits[1].id && Math.abs(lengthHits[1].start - lengthHits[0].end) <= 18) {
    const sumMeters = (lengthHits[0].qty * lengthHits[0].factor) + (lengthHits[1].qty * lengthHits[1].factor);
    combinedHtml = `
      <div class="bm-sum-banner">
        <strong>Medida composta detectada:</strong>
        ${escapeHtml(formatQuantityLabel(lengthHits[0].qty))} ${escapeHtml(lengthHits[0].unitName)} +
        ${escapeHtml(formatQuantityLabel(lengthHits[1].qty))} ${escapeHtml(lengthHits[1].unitName)}
        &asymp; <strong style="color:var(--accent);">${escapeHtml(FORMATTERS.length(sumMeters))}</strong>
      </div>
    `;
  }

  const cardsHtml = hits.map((h, idx) => {
    const isTime = h.category === 'time' || !h.factor;
    const exprLabel = isTime
      ? `Expressão no texto: "${h.matchedText}"`
      : `${formatQuantityLabel(h.qty, h.qtyMax)} × ${h.unitName} (1 un. ≈ ${h.unitModern})`;

    return `
      <article class="bm-card" data-bm-card="${idx}">
        <div class="bm-card-top">
          <span class="bm-unit-name">${escapeHtml(h.unitName)}</span>
          <span class="bm-cat-tag">${escapeHtml(h.categoryLabel)}</span>
        </div>

        <div class="bm-value-box">
          <span class="bm-value-expr" data-bm-expr="${idx}">${escapeHtml(exprLabel)}</span>
          <span class="bm-value-modern" data-bm-val="${idx}">&asymp; ${escapeHtml(h.modernValue)}</span>
        </div>

        ${!isTime ? `
          <div class="bm-calc-row">
            <label for="bm-qty-${idx}">Testar outra quantidade:</label>
            <input
              type="number"
              min="0"
              step="any"
              class="bm-qty-input"
              id="bm-qty-${idx}"
              data-bm-qty-idx="${idx}"
              value="${Number(h.qty) || 1}"
            />
          </div>
        ` : ''}

        ${h.note ? `<div class="bm-note">${escapeHtml(h.note)}</div>` : ''}
        ${h.excerpt ? `<div class="bm-quote">Trecho: "...${escapeHtml(h.excerpt)}..."</div>` : ''}
      </article>
    `;
  }).join('');

  const hasMoney = hits.some((h) => h.category === 'money');
  const moneyButtonHtml = hasMoney
    ? '<button type="button" id="bm-open-money" style="display:block;width:100%;padding:10px 14px;margin:0 0 10px;border:1px solid var(--border);border-radius:999px;background:transparent;color:var(--accent);font-weight:700;cursor:pointer;">Poder de compra na época (Dinheiro e Poder de Compra)</button>'
    : '';
  modal.body.innerHTML = `<div class="bm-modal-list">${combinedHtml}${moneyButtonHtml}${cardsHtml}</div>`;
  const moneyBtn = modal.body.querySelector('#bm-open-money');
  if (moneyBtn) {
    moneyBtn.addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent('app:open-visual-studio', {
        detail: { initialTab: 'dinheiro-poder-compra' }
      }));
    });
  }

  modal.body.querySelectorAll('[data-bm-qty-idx]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const idx = Number(inp.getAttribute('data-bm-qty-idx'));
      const h = hits[idx];
      if (!h || !h.factor) return;
      const q = Math.max(0, Number(inp.value) || 0);
      const valEl = modal.body.querySelector(`[data-bm-val="${idx}"]`);
      const exprEl = modal.body.querySelector(`[data-bm-expr="${idx}"]`);
      if (valEl) {
        valEl.textContent = `≈ ${formatConvertedValue(h.category, q, null, h.factor)}`;
      }
      if (exprEl) {
        exprEl.textContent = `${formatQuantityLabel(q)} × ${h.unitName} (1 un. ≈ ${h.unitModern})`;
      }
    });
  });
}

// FIM bible-measures.js

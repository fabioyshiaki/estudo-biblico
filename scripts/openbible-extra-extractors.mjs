import fs from 'node:fs';
import path from 'node:path';

const ALLOWED_MODIFIERS = new Set(['<', 'along', 'near', 'on', '>']);

// Base hidrográfica bíblica curada (v2) em GeoJSON ([lng, lat]) dividida em 5 categorias:
// 'rivers' | 'lakes' | 'seas' | 'oceans' | 'other' — traçados estritamente sobre água real.
const CURATED_WATER_FEATURES = [
  // ========================== LAGOS (lakes) ==========================
  {
    type: 'Feature',
    properties: {
      title: 'Mar da Galileia (Lago de Genesaré / Quinerete)',
      nameEn: 'Sea of Galilee',
      featureType: 'sea',
      kind: 'water',
      waterCategory: 'lakes',
      note: 'Lago de água doce na Galileia (c. 21 km × 13 km), centro do ministério de Jesus (Mt 4:18; Mc 4:35).'
    },
    geometry: {
      type: 'Polygon',
      coordinates: [[[35.566, 32.891], [35.605, 32.888], [35.638, 32.852], [35.644, 32.800], [35.632, 32.745], [35.602, 32.708], [35.574, 32.710], [35.556, 32.752], [35.534, 32.796], [35.524, 32.840], [35.545, 32.875], [35.566, 32.891]]]
    }
  },
  {
    type: 'Feature',
    properties: {
      title: 'Mar Morto (Lago Salgado)',
      nameEn: 'Dead Sea',
      featureType: 'sea',
      kind: 'water',
      waterCategory: 'lakes',
      note: 'Lago hipersalino no ponto mais baixo da superfície terrestre (c. -430 m), limite oriental de Judá (Gn 14:3; Js 15:5).'
    },
    geometry: {
      type: 'MultiPolygon',
      coordinates: [
        [[[35.505, 31.764], [35.558, 31.750], [35.575, 31.650], [35.570, 31.540], [35.556, 31.430], [35.536, 31.335], [35.485, 31.300], [35.425, 31.300], [35.390, 31.380], [35.395, 31.480], [35.415, 31.590], [35.455, 31.700], [35.505, 31.764]]],
        [[[35.415, 31.255], [35.465, 31.230], [35.465, 31.120], [35.425, 31.055], [35.375, 31.080], [35.375, 31.200], [35.415, 31.255]]]
      ]
    }
  },
  {
    type: 'Feature',
    properties: {
      title: 'Águas de Merom (Antigo Lago Hulé)',
      nameEn: 'Waters of Merom',
      featureType: 'sea',
      kind: 'water',
      waterCategory: 'lakes',
      note: 'Lago ao norte do Mar da Galileia ligado à campanha do norte de Josué (Js 11:5–7).'
    },
    geometry: {
      type: 'Polygon',
      coordinates: [[[35.600, 33.088], [35.622, 33.085], [35.625, 33.058], [35.605, 33.050], [35.592, 33.068], [35.600, 33.088]]]
    }
  },

  // ========================== MARES (seas) ==========================
  {
    type: 'Feature',
    properties: {
      title: 'Mar Mediterrâneo (Mar Grande)',
      nameEn: 'Mediterranean Sea',
      featureType: 'sea',
      kind: 'water',
      waterCategory: 'seas',
      note: 'Fronteira ocidental da Terra Prometida e principal rota marítima de Jonas e Paulo (Nm 34:6; At 13–28).'
    },
    geometry: {
      type: 'MultiPolygon',
      coordinates: [
        [[[30.2, 31.8], [33.5, 31.8], [34.5, 32.4], [35.0, 33.4], [35.3, 34.4], [34.6, 34.5], [32.3, 34.4], [29.8, 33.4], [30.2, 31.8]]],
        [[[15.2, 34.2], [22.5, 33.4], [24.2, 34.4], [20.5, 36.2], [16.2, 36.6], [15.2, 35.4], [15.2, 34.2]]]
      ]
    }
  },
  {
    type: 'Feature',
    properties: {
      title: 'Mar Vermelho (Golfos de Suez e Ácaba)',
      nameEn: 'Red Sea',
      featureType: 'sea',
      kind: 'water',
      waterCategory: 'seas',
      note: 'Golfos de Suez e Ácaba ladeando a Península do Sinai; mar do Êxodo e da frota de Salomão em Eziom-Geber (Êx 14–15; 1Rs 9:26).'
    },
    geometry: {
      type: 'MultiPolygon',
      coordinates: [
        [[[32.53, 29.93], [32.60, 29.88], [32.76, 29.40], [33.12, 28.88], [33.54, 28.35], [33.86, 27.95], [33.74, 27.88], [33.32, 28.38], [32.92, 28.95], [32.62, 29.48], [32.53, 29.93]]],
        [[[34.95, 29.52], [34.99, 29.48], [34.84, 29.02], [34.65, 28.52], [34.50, 28.08], [34.42, 28.12], [34.56, 28.56], [34.76, 29.06], [34.95, 29.52]]],
        [[[33.90, 27.78], [34.48, 27.80], [35.30, 26.60], [36.20, 25.00], [37.40, 23.00], [36.40, 22.80], [35.20, 24.80], [34.30, 26.50], [33.90, 27.78]]]
      ]
    }
  },
  {
    type: 'Feature',
    properties: {
      title: 'Mar Egeu',
      nameEn: 'Aegean Sea',
      featureType: 'sea',
      kind: 'water',
      waterCategory: 'seas',
      note: 'Braço do Mediterrâneo entre a Grécia e a Ásia Menor, cruzado por Paulo e palco da ilha de Patmos (At 16:11; 20:14; Ap 1:9).'
    },
    geometry: {
      type: 'Polygon',
      coordinates: [[[24.1, 36.2], [26.2, 36.2], [26.5, 37.8], [25.6, 39.6], [24.4, 39.8], [23.8, 38.6], [24.1, 36.2]]]
    }
  },
  {
    type: 'Feature',
    properties: {
      title: 'Mar Adriático (Mar de Ádria)',
      nameEn: 'Adriatic Sea',
      featureType: 'sea',
      kind: 'water',
      waterCategory: 'seas',
      note: 'Mar entre a Itália, o Ilírico e a Grécia mencionado na tempestade de Paulo rumo a Malta (At 27:27; Rm 15:19).'
    },
    geometry: {
      type: 'Polygon',
      coordinates: [[[14.0, 42.8], [16.0, 41.9], [18.5, 40.3], [19.0, 38.2], [17.0, 37.6], [16.5, 39.8], [14.8, 41.8], [13.5, 43.4], [14.0, 42.8]]]
    }
  },
  {
    type: 'Feature',
    properties: {
      title: 'Mar Negro (Mar do Ponto)',
      nameEn: 'Black Sea',
      featureType: 'sea',
      kind: 'water',
      waterCategory: 'seas',
      note: 'Banhava as províncias romanas do Ponto e Bitínia mencionadas em 1 Pedro 1:1 e Atos 2:9.'
    },
    geometry: {
      type: 'Polygon',
      coordinates: [[[29.0, 41.8], [33.0, 42.0], [37.5, 41.8], [40.5, 42.2], [39.5, 43.6], [35.0, 44.2], [30.5, 44.0], [28.6, 43.0], [29.0, 41.8]]]
    }
  },
  {
    type: 'Feature',
    properties: {
      title: 'Golfo Pérsico',
      nameEn: 'Persian Gulf',
      featureType: 'sea',
      kind: 'water',
      waterCategory: 'seas',
      note: 'Desembocadura dos rios Eufrates e Tigre junto à Caldeia (Ur) e à Pérsia (Elão/Susã).'
    },
    geometry: {
      type: 'Polygon',
      coordinates: [[[48.6, 29.8], [49.8, 29.6], [51.0, 27.6], [52.6, 26.2], [54.4, 25.8], [53.2, 24.8], [51.6, 25.8], [50.2, 27.2], [48.9, 28.8], [48.6, 29.8]]]
    }
  },

  // ========================== OCEANOS (oceans) ==========================
  {
    type: 'Feature',
    properties: {
      title: 'Oceano Atlântico (Oeste de Társis / Gibraltar)',
      nameEn: 'Atlantic Ocean',
      featureType: 'sea',
      kind: 'water',
      waterCategory: 'oceans',
      note: 'Limite oceânico ocidental do mundo antigo além do Estreito de Gibraltar, ligado às rotas comerciais de Társis e Espanha (Jn 1:3; Rm 15:24).'
    },
    geometry: {
      type: 'Polygon',
      coordinates: [[[-12.0, 39.5], [-9.6, 39.2], [-9.2, 36.6], [-6.8, 35.8], [-10.0, 33.0], [-13.5, 34.5], [-13.5, 38.5], [-12.0, 39.5]]]
    }
  },
  {
    type: 'Feature',
    properties: {
      title: 'Oceano Índico (Mar Arábico / Rotas de Ofir e Sabá)',
      nameEn: 'Indian Ocean',
      featureType: 'sea',
      kind: 'water',
      waterCategory: 'oceans',
      note: 'Acesso oceânico ao sul da Arábia e do Mar Vermelho ligado ao comércio de ouro, especiarias e marfim de Ofir e Sabá (1Rs 9:26–28; 10:11).'
    },
    geometry: {
      type: 'Polygon',
      coordinates: [[[52.0, 14.2], [58.5, 17.5], [63.5, 20.5], [64.0, 14.0], [56.0, 11.5], [49.0, 12.2], [45.2, 12.4], [45.4, 12.8], [52.0, 14.2]]]
    }
  },

  // ========================== RIOS (rivers) ==========================
  {
    type: 'Feature',
    properties: { title: 'Rio Jordão', nameEn: 'Jordan River', featureType: 'river', kind: 'water', waterCategory: 'rivers', note: 'Principal rio de Israel, das nascentes do Hermom até o Mar Morto (Js 3; 2Rs 5; Mt 3).' },
    geometry: {
      type: 'LineString',
      coordinates: [[35.652, 33.248], [35.616, 33.130], [35.612, 33.035], [35.622, 32.948], [35.605, 32.892], [35.572, 32.710], [35.565, 32.620], [35.558, 32.510], [35.552, 32.390], [35.564, 32.265], [35.554, 32.140], [35.542, 32.010], [35.548, 31.880], [35.546, 31.766]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio Eufrates', nameEn: 'Euphrates River', featureType: 'river', kind: 'water', waterCategory: 'rivers', note: 'Grande rio da Mesopotâmia mencionado desde o Éden até o Apocalipse (Gn 2:14; 15:18; Jr 46; Ap 9:14).' },
    geometry: {
      type: 'LineString',
      coordinates: [[38.750, 38.200], [38.015, 36.829], [38.120, 36.020], [39.010, 35.940], [40.140, 35.330], [40.910, 34.450], [42.380, 34.120], [43.780, 33.350], [44.421, 32.542], [45.280, 31.320], [46.103, 30.963], [47.430, 31.000], [48.550, 29.950]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio Tigre (Hidequel)', nameEn: 'Tigris River', featureType: 'river', kind: 'water', waterCategory: 'rivers', note: 'Rio oriental da Mesopotâmia junto a Nínive e Assur (Gn 2:14; Dn 10:4).' },
    geometry: {
      type: 'LineString',
      coordinates: [[40.220, 37.910], [41.780, 37.710], [42.360, 37.250], [43.153, 36.359], [43.260, 35.457], [43.880, 34.200], [44.366, 33.315], [45.820, 32.510], [47.150, 31.840], [47.430, 31.000]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio Nilo (e Delta)', nameEn: 'Nile River', featureType: 'river', kind: 'water', waterCategory: 'rivers', note: 'Eixo vital do Egito bíblico (Gn 41; Êx 1–7; Is 19).' },
    geometry: {
      type: 'MultiLineString',
      coordinates: [
        [[32.890, 24.090], [32.640, 25.690], [31.690, 26.560], [31.180, 27.180], [30.760, 28.100], [31.110, 29.070], [31.235, 30.050], [31.130, 30.180]],
        [[31.130, 30.180], [30.820, 30.720], [30.420, 31.400]],
        [[31.130, 30.180], [31.250, 30.780], [31.810, 31.490]]
      ]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio Jarmuque', nameEn: 'Yarmouk River', featureType: 'river', kind: 'water', waterCategory: 'rivers', note: 'Principal afluente oriental do rio Jordão, entre Basã e Gileade.' },
    geometry: {
      type: 'LineString',
      coordinates: [[36.120, 32.735], [35.920, 32.720], [35.750, 32.695], [35.635, 32.665], [35.565, 32.638]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio Jaboque', nameEn: 'Jabbok River', featureType: 'river', kind: 'water', waterCategory: 'rivers', note: 'Afluente oriental do Jordão onde Jacó lutou com o anjo em Peniel (Gn 32:22).' },
    geometry: {
      type: 'LineString',
      coordinates: [[35.980, 32.010], [35.995, 32.140], [35.850, 32.195], [35.680, 32.185], [35.556, 32.105]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio Arnom', nameEn: 'Arnon River', featureType: 'river', kind: 'water', waterCategory: 'rivers', note: 'Profundo cânion a leste do Mar Morto que separava Moabe dos amorreus (Nm 21:13; Dt 2:24).' },
    geometry: {
      type: 'LineString',
      coordinates: [[36.020, 31.340], [35.860, 31.420], [35.720, 31.455], [35.566, 31.465]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio Quisom', nameEn: 'Kishon River', featureType: 'river', kind: 'water', waterCategory: 'rivers', note: 'Atravessa o vale de Jezreel junto ao Monte Carmelo (Jz 4–5; 1Rs 18:40).' },
    geometry: {
      type: 'LineString',
      coordinates: [[35.340, 32.545], [35.230, 32.630], [35.125, 32.715], [35.035, 32.812]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio Litani (Leontes)', nameEn: 'Litani River', featureType: 'river', kind: 'water', waterCategory: 'rivers', note: 'Principal curso d\'água do sul do Líbano, ao norte de Tiro e da Alta Galileia.' },
    geometry: {
      type: 'LineString',
      coordinates: [[36.120, 33.950], [35.720, 33.540], [35.530, 33.330], [35.242, 33.335]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio Abana (Barada — Damasco)', nameEn: 'Abana River', featureType: 'river', kind: 'water', waterCategory: 'rivers', note: 'Rio de Damasco citado por Naamã em comparação com o Jordão (2Rs 5:12).' },
    geometry: {
      type: 'LineString',
      coordinates: [[36.050, 33.660], [36.180, 33.560], [36.280, 33.514], [36.450, 33.510]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio Orontes (Antioquia da Síria)', nameEn: 'Orontes River', featureType: 'river', kind: 'water', waterCategory: 'rivers', note: 'Grande rio da Síria que banhava Ribla, Hamate e Antioquia da Síria (At 11:26; 13:1).' },
    geometry: {
      type: 'LineString',
      coordinates: [[36.350, 34.250], [36.650, 34.750], [36.750, 35.140], [36.380, 35.800], [36.160, 36.202], [35.960, 36.050]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio Habor (Gozã — Exílio Assírio)', nameEn: 'Habor River', featureType: 'river', kind: 'water', waterCategory: 'rivers', note: 'Afluente do Eufrates para onde parte do Reino do Norte foi deportada em 722 a.C. (2Rs 17:6).' },
    geometry: {
      type: 'LineString',
      coordinates: [[40.050, 36.850], [40.750, 36.500], [40.750, 35.800], [40.420, 35.130]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio / Canal Quebar (Babilônia)', nameEn: 'Chebar Canal', featureType: 'river', kind: 'water', waterCategory: 'rivers', note: 'Canal babilônico junto ao qual o profeta Ezequiel recebeu suas visões (Ez 1:1–3).' },
    geometry: {
      type: 'LineString',
      coordinates: [[44.421, 32.542], [44.750, 32.320], [45.180, 32.120], [45.500, 31.820]]
    }
  },

  // ========================== OUTROS: RIBEIROS, WADIS, FONTES E POÇOS (other) ==========================
  {
    type: 'Feature',
    properties: { title: 'Ribeiro de Cedrom', nameEn: 'Kidron Brook', featureType: 'river', kind: 'water', waterCategory: 'other', note: 'Vale torrencial entre Jerusalém e o Monte das Oliveiras descendo até o Mar Morto (2Sm 15:23; Jo 18:1).' },
    geometry: {
      type: 'LineString',
      coordinates: [[35.238, 31.792], [35.241, 31.770], [35.275, 31.732], [35.355, 31.692], [35.432, 31.662]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Ribeiro do Egito (Wadi el-Arish)', nameEn: 'Brook of Egypt', featureType: 'river', kind: 'water', waterCategory: 'other', note: 'Wadi sazonal que marca a fronteira sudoeste da Terra Prometida (Nm 34:5; Js 15:4).' },
    geometry: {
      type: 'LineString',
      coordinates: [[34.220, 29.850], [34.110, 30.320], [33.940, 30.760], [33.802, 31.142]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Ribeiro de Querite (Gileade)', nameEn: 'Brook Cherith', featureType: 'river', kind: 'water', waterCategory: 'other', note: 'Refúgio de Elias durante a seca, a leste do Jordão (1Rs 17:3–7).' },
    geometry: {
      type: 'LineString',
      coordinates: [[35.740, 32.350], [35.650, 32.320], [35.570, 32.300]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Ribeiro / Vale de Soreque', nameEn: 'Brook Sorek', featureType: 'river', kind: 'water', waterCategory: 'other', note: 'Curso d\'água que desce das colinas de Judá por Bete-Semes até o Mediterrâneo (Jz 16:4; 1Sm 6).' },
    geometry: {
      type: 'LineString',
      coordinates: [[35.120, 31.765], [34.974, 31.751], [34.820, 31.835], [34.695, 31.930]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Ribeiro de Besor', nameEn: 'Brook Besor', featureType: 'river', kind: 'water', waterCategory: 'other', note: 'Ribeiro no sul de Judá onde duzentos homens exaustos de Davi aguardaram (1Sm 30:9–10).' },
    geometry: {
      type: 'LineString',
      coordinates: [[34.760, 31.220], [34.610, 31.320], [34.480, 31.425], [34.375, 31.460]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Ribeiro de Zerede (Wadi el-Hasa)', nameEn: 'Brook Zered', featureType: 'river', kind: 'water', waterCategory: 'other', note: 'Fronteira natural entre Edom e Moabe atravessada por Israel no fim dos 40 anos (Dt 2:13–14).' },
    geometry: {
      type: 'LineString',
      coordinates: [[35.920, 30.920], [35.720, 30.990], [35.530, 31.045], [35.430, 31.055]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Wadi el-Kelt (Deserto da Judeia)', nameEn: 'Wadi Qelt', featureType: 'river', kind: 'water', waterCategory: 'other', note: 'Desfiladeiro com nascentes ao longo da antiga estrada de Jerusalém a Jericó (Lc 10:30).' },
    geometry: {
      type: 'LineString',
      coordinates: [[35.290, 31.825], [35.360, 31.840], [35.425, 31.852], [35.480, 31.858]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Fonte de Giom (Jerusalém)', nameEn: 'Gihon Spring', featureType: 'water', kind: 'water', waterCategory: 'other', note: 'Principal nascente de Jerusalém, canalizada pelo Túnel de Ezequias (1Rs 1:33; 2Cr 32:30).' },
    geometry: { type: 'Point', coordinates: [35.2364, 31.7731] }
  },
  {
    type: 'Feature',
    properties: { title: 'Tanque de Siloé (Jerusalém)', nameEn: 'Pool of Siloam', featureType: 'water', kind: 'water', waterCategory: 'other', note: 'Reservatório ao sul da Cidade de Davi onde Jesus curou o cego de nascença (Jo 9:7).' },
    geometry: { type: 'Point', coordinates: [35.2351, 31.7706] }
  },
  {
    type: 'Feature',
    properties: { title: 'Tanque de Betesda (Jerusalém)', nameEn: 'Pool of Bethesda', featureType: 'water', kind: 'water', waterCategory: 'other', note: 'Tanque junto à Porta das Ovelhas onde Jesus curou o paralítico de 38 anos (Jo 5:2–9).' },
    geometry: { type: 'Point', coordinates: [35.2360, 31.7814] }
  },
  {
    type: 'Feature',
    properties: { title: 'Fonte de En-Gedi', nameEn: 'Spring of En-gedi', featureType: 'water', kind: 'water', waterCategory: 'other', note: 'Oásis com fontes perenes junto ao Mar Morto, refúgio de Davi (1Sm 24:1).' },
    geometry: { type: 'Point', coordinates: [35.3886, 31.4628] }
  },
  {
    type: 'Feature',
    properties: { title: 'Fonte de Harode (Gideão)', nameEn: 'Spring of Harod', featureType: 'water', kind: 'water', waterCategory: 'other', note: 'Nascente no sopé do Gilboa onde Gideão selecionou os 300 homens (Jz 7:1–7).' },
    geometry: { type: 'Point', coordinates: [35.3564, 32.5506] }
  },
  {
    type: 'Feature',
    properties: { title: 'Fonte de Eliseu (Jericó)', nameEn: 'Elisha Spring', featureType: 'water', kind: 'water', waterCategory: 'other', note: 'Nascente junto à Jericó antiga cujas águas foram tornadas saudáveis por Eliseu (2Rs 2:19–22).' },
    geometry: { type: 'Point', coordinates: [35.4436, 31.8708] }
  },
  {
    type: 'Feature',
    properties: { title: 'Poço de Jacó (Sicar)', nameEn: 'Jacob Well', featureType: 'water', kind: 'water', waterCategory: 'other', note: 'Poço profundo em Samaria onde Jesus falou sobre a água viva à mulher samaritana (Jo 4:6–14).' },
    geometry: { type: 'Point', coordinates: [35.2853, 32.2094] }
  },
  {
    type: 'Feature',
    properties: { title: 'Poço de Berseba', nameEn: 'Well of Beersheba', featureType: 'water', kind: 'water', waterCategory: 'other', note: 'Poço do juramento entre Abraão e Abimeleque no Neguebe (Gn 21:30–31).' },
    geometry: { type: 'Point', coordinates: [34.8408, 31.2449] }
  }
];

function cleanName(raw) {
  return String(raw || '')
    .replace(/\s+\d+$/, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function asArray(val) {
  if (Array.isArray(val)) return val;
  if (val === undefined || val === null || val === '') return [];
  return [val];
}

function round4(n) {
  return Math.round(Number(n) * 10000) / 10000;
}

function parseLonLatSimple(val) {
  if (!val) return null;
  if (typeof val === 'string') {
    const parts = val.split(',').map((s) => Number(s.trim()));
    if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
      const lng = parts[0];
      const lat = parts[1];
      if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        return { lat, lng };
      }
    }
    return null;
  }
  if (Array.isArray(val) && val.length >= 2) {
    const lng = Number(val[0]);
    const lat = Number(val[1]);
    if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return { lat, lng };
    }
  }
  return null;
}

function getModernLabel(modernRec) {
  if (!modernRec || typeof modernRec !== 'object') return '';
  return cleanName(
    modernRec.friendly_id ||
    modernRec.name ||
    modernRec.title ||
    (Array.isArray(modernRec.names) && modernRec.names[0] && (modernRec.names[0].name || modernRec.names[0])) ||
    ''
  );
}

function extractScoreMetrics(ident) {
  if (!ident || typeof ident !== 'object') {
    return { confidence: null, trend: 0, sortScore: 0 };
  }

  let confidence = null;
  let trend = 0;
  let sortScore = 0;

  if (typeof ident.score === 'number' && Number.isFinite(ident.score)) {
    sortScore = ident.score;
    confidence = Math.max(0, Math.min(1000, Math.round(ident.score)));
  } else if (ident.score && typeof ident.score === 'object') {
    const tt = Number(ident.score.time_total);
    const vt = Number(ident.score.vote_total);
    const slope = Number(ident.score.time_slope);

    if (Number.isFinite(tt)) {
      confidence = Math.max(0, Math.min(1000, Math.round(tt)));
      sortScore = tt;
    } else if (Number.isFinite(vt)) {
      sortScore = vt;
      confidence = vt >= 500
        ? Math.min(960, 720 + Math.round((vt - 500) / 4))
        : Math.max(40, Math.min(720, Math.round((vt / 500) * 720)));
    }

    if (Number.isFinite(slope)) {
      if (slope >= 2.5) trend = 1;
      else if (slope <= -2.5) trend = -1;
    } else if (Array.isArray(ident.score.time_values) && ident.score.time_values.length >= 2) {
      const vals = ident.score.time_values.map(Number).filter(Number.isFinite);
      if (vals.length >= 2) {
        const diff = vals[vals.length - 1] - vals[0];
        if (diff >= 60) trend = 1;
        else if (diff <= -60) trend = -1;
      }
    }
  }

  return { confidence, trend, sortScore };
}

function collectPreciseGeometryIds(obj, outArr) {
  if (!obj || typeof obj !== 'object') return;
  for (const field of ['precise_geometry_id', 'geometry_id']) {
    if (obj[field]) outArr.push(String(obj[field]));
  }
}

function resolveIdentificationTarget(ident, modernById, ancientById, modernCoordsById, geomCoordsById, resolveAncientGeo) {
  if (!ident || typeof ident !== 'object') return null;

  let pt = parseLonLatSimple(ident.lonlat) ||
    (ident.modern_id ? modernCoordsById.get(ident.modern_id) : null) ||
    (ident.geometry_id ? geomCoordsById.get(ident.geometry_id) : null);

  let modernId = ident.modern_id || (ident.id_source === 'modern' ? ident.id : '') || '';
  const geometryIds = [];
  collectPreciseGeometryIds(ident, geometryIds);

  let radiusMeters = Number(ident.geometry_radius_meters);
  if (!Number.isFinite(radiusMeters) || radiusMeters <= 0) radiusMeters = 0;

  if (!pt && ident.id_source === 'modern' && ident.id && modernCoordsById.has(ident.id)) {
    pt = modernCoordsById.get(ident.id);
    modernId = ident.id;
  }

  if (Array.isArray(ident.resolutions)) {
    for (const res of ident.resolutions) {
      if (!res || typeof res !== 'object') continue;
      collectPreciseGeometryIds(res, geometryIds);
      if (!radiusMeters && Number.isFinite(Number(res.geometry_radius_meters)) && Number(res.geometry_radius_meters) > 0) {
        radiusMeters = Math.round(Number(res.geometry_radius_meters));
      }
      if (!modernId && res.modern_id) modernId = String(res.modern_id);

      if (!pt) {
        pt =
          parseLonLatSimple(res.lonlat) ||
          (res.modern_id ? modernCoordsById.get(res.modern_id) : null) ||
          (res.geometry_id ? geomCoordsById.get(res.geometry_id) : null);
        if (!pt && res.ancient_id && ancientById.has(res.ancient_id)) {
          const sub = resolveAncientGeo(ancientById.get(res.ancient_id));
          if (sub && sub.pt) {
            pt = sub.pt;
            if (!modernId && sub.modernId) modernId = sub.modernId;
          }
        }
      }
    }
  }

  const modernRec = modernId ? modernById.get(modernId) : null;
  collectPreciseGeometryIds(modernRec, geometryIds);

  const modernName = getModernLabel(modernRec) || cleanName(ident.description || '');
  const rawMod = String(ident.modifier || '').trim().toLowerCase();
  const modifier = ALLOWED_MODIFIERS.has(rawMod) ? rawMod : '';

  return {
    pt,
    modernId,
    modernName,
    modifier,
    radiusMeters: Math.round(radiusMeters),
    geometryIds: Array.from(new Set(geometryIds))
  };
}

export function extractIdentificationDetails(
  ancientRec,
  { modernById, ancientById, modernCoordsById, geomCoordsById, resolveAncientGeo, primaryCoords, primaryModernId }
) {
  const idents = Array.isArray(ancientRec && ancientRec.identifications)
    ? ancientRec.identifications
    : [];

  const sourceSet = new Set();
  for (const ident of idents) {
    if (ident && ident.votes && Array.isArray(ident.votes.sources)) {
      for (const s of ident.votes.sources) {
        const clean = String(s || '').trim();
        if (clean) sourceSet.add(clean);
      }
    }
  }

  const ranked = idents
    .map((ident) => ({
      ident,
      metrics: extractScoreMetrics(ident)
    }))
    .sort((a, b) => b.metrics.sortScore - a.metrics.sortScore);

  const primaryModernRec = primaryModernId ? modernById.get(primaryModernId) : null;
  let confidence = null;
  let trend = 0;
  let modernName = getModernLabel(primaryModernRec);
  let modifier = '';
  let radiusMeters = 0;
  const primaryGeometryIds = [];
  const allModernIds = new Set();
  if (primaryModernId) allModernIds.add(String(primaryModernId));
  collectPreciseGeometryIds(ancientRec, primaryGeometryIds);
  collectPreciseGeometryIds(primaryModernRec, primaryGeometryIds);

  const candidates = [];
  const seenCand = new Set();
  const pLat = primaryCoords ? Number(primaryCoords.lat) : NaN;
  const pLng = primaryCoords ? Number(primaryCoords.lng) : NaN;

  ranked.forEach((item, idx) => {
    const resolved = resolveIdentificationTarget(
      item.ident,
      modernById,
      ancientById,
      modernCoordsById,
      geomCoordsById,
      resolveAncientGeo
    );
    if (!resolved) return;
    if (resolved.modernId) allModernIds.add(String(resolved.modernId));

    if (idx === 0) {
      confidence = item.metrics.confidence;
      trend = item.metrics.trend;
      if (resolved.modernName) modernName = resolved.modernName;
      modifier = resolved.modifier;
      radiusMeters = resolved.radiusMeters;
      for (const gid of resolved.geometryIds) {
        if (!primaryGeometryIds.includes(gid)) primaryGeometryIds.push(gid);
      }
      return;
    }

    if (!resolved.pt || candidates.length >= 4) return;
    if (item.metrics.confidence !== null && item.metrics.confidence < 30) return;

    const cLat = round4(resolved.pt.lat);
    const cLng = round4(resolved.pt.lng);
    const distFromPrimary = Number.isFinite(pLat) && Number.isFinite(pLng)
      ? Math.hypot(cLat - pLat, cLng - pLng)
      : 999;

    const candLabel = resolved.modernName || `Hipótese #${candidates.length + 2}`;
    if (distFromPrimary < 0.015 && candLabel.toLowerCase() === modernName.toLowerCase()) {
      return;
    }

    const sig = `${cLat.toFixed(2)}|${cLng.toFixed(2)}|${candLabel.toLowerCase()}`;
    if (seenCand.has(sig)) return;
    seenCand.add(sig);

    candidates.push([
      candLabel,
      cLat,
      cLng,
      item.metrics.confidence !== null ? item.metrics.confidence : 0,
      resolved.modifier || '',
      resolved.radiusMeters || 0
    ]);
  });

  if (confidence === null && ancientRec && ancientRec.modern_associations && typeof ancientRec.modern_associations === 'object') {
    const vals = Object.values(ancientRec.modern_associations);
    if (vals.length) {
      const first = vals[0];
      const raw = typeof first === 'number'
        ? first
        : Number(first && (first.time_total ?? first.score ?? 0));
      if (Number.isFinite(raw) && raw > 0) {
        confidence = Math.max(0, Math.min(1000, Math.round(raw)));
      }
    }
  }

  return {
    confidence,
    trend,
    modernName,
    modifier,
    radiusMeters,
    sourceCount: sourceSet.size,
    candidates,
    primaryGeometryIds: Array.from(new Set(primaryGeometryIds)),
    allModernIds: Array.from(allModernIds)
  };
}

// ============================================================================
// EXTRAÇÃO LIMPA DE CORPOS D'ÁGUA REAIS (v2 — ZERO POLÍGONOS DE TERRA SECA)
// ============================================================================

function collectGeoJsonFilesMap(rootDir) {
  const map = new Map();
  const geoDir = path.join(rootDir, 'geometry');
  if (!fs.existsSync(geoDir)) return map;

  const queue = [geoDir];
  while (queue.length) {
    const cur = queue.shift();
    let ents;
    try {
      ents = fs.readdirSync(cur, { withFileTypes: true });
    } catch (err) {
      continue;
    }
    for (const ent of ents) {
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) {
        queue.push(full);
      } else if (ent.isFile() && /\.(?:geojson|json)$/i.test(ent.name)) {
        const base = ent.name.replace(/\.(?:geojson|json)$/i, '').toLowerCase();
        const relFromGeo = path.relative(geoDir, full).replace(/\\/g, '/').toLowerCase();
        if (!map.has(base)) map.set(base, full);
        if (!map.has(relFromGeo)) map.set(relFromGeo, full);
      }
    }
  }
  return map;
}

function simplifyLineCoords(coords, maxPts = 40) {
  if (!Array.isArray(coords) || coords.length <= maxPts) {
    return (Array.isArray(coords) ? coords : [])
      .filter((p) => Array.isArray(p) && p.length >= 2 && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1])))
      .map((p) => [round4(p[0]), round4(p[1])]);
  }
  const step = Math.max(1, (coords.length - 1) / (maxPts - 1));
  const out = [];
  for (let i = 0; i < maxPts; i++) {
    const idx = Math.min(coords.length - 1, Math.round(i * step));
    const p = coords[idx];
    if (Array.isArray(p) && p.length >= 2 && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1]))) {
      out.push([round4(p[0]), round4(p[1])]);
    }
  }
  return out;
}

function readRealRiverLineFromFile(filePath) {
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return null;

    const geoms = [];
    if (parsed.type === 'FeatureCollection' && Array.isArray(parsed.features)) {
      for (const f of parsed.features) {
        if (f && f.geometry) geoms.push(f.geometry);
      }
    } else if (parsed.type === 'Feature' && parsed.geometry) {
      geoms.push(parsed.geometry);
    } else if (parsed.type) {
      geoms.push(parsed);
    }

    for (const g of geoms) {
      if (!g || !g.type) continue;
      if (g.type === 'LineString' && Array.isArray(g.coordinates)) {
        const line = simplifyLineCoords(g.coordinates, 44);
        if (line.length >= 3) return { type: 'LineString', coordinates: line };
      }
      if (g.type === 'MultiLineString' && Array.isArray(g.coordinates)) {
        const lines = g.coordinates
          .slice(0, 6)
          .map((l) => simplifyLineCoords(l, 28))
          .filter((l) => l.length >= 3);
        if (lines.length) return { type: 'MultiLineString', coordinates: lines };
      }
    }
    return null;
  } catch (err) {
    return null;
  }
}

function resolveCandidateGeoPath(tmpDir, relPath, fileMap) {
  if (!relPath) return '';
  const clean = String(relPath).replace(/^\/+/, '').trim();
  const candidates = [
    path.join(tmpDir, clean),
    path.join(tmpDir, 'geometry', clean)
  ];
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  const base = path.basename(clean).replace(/\.(?:geojson|json)$/i, '').toLowerCase();
  return fileMap.get(clean.toLowerCase()) || fileMap.get(base) || '';
}

function classifyOpenBibleLinearWater(ent) {
  const hay = normalizeAscii(`${ent.nameEn || ''} ${ent.namePt || ''}`);
  if (/\b(?:brook|wadi|stream|ribeiro|torrente|canal|ford)\b/.test(hay)) {
    return 'other';
  }
  return 'rivers';
}

export function buildWaterAndRegionGeometries(tmpDir, entries, geometryRows, outFile) {
  const fileMap = collectGeoJsonFilesMap(tmpDir);
  const geomPathById = new Map();

  for (const g of Array.isArray(geometryRows) ? geometryRows : []) {
    if (!g || !g.id) continue;
    const metaStr = normalizeAscii(JSON.stringify(g).slice(0, 260));
    if (metaStr.includes('approximate') || metaStr.includes('radius') || metaStr.includes('rough')) {
      continue;
    }
    const idLow = String(g.id).toLowerCase();
    const rawFile = g.geojson_file || (g.formats && g.formats.geojson) || g.file || '';
    const resolved = resolveCandidateGeoPath(tmpDir, rawFile, fileMap) || fileMap.get(idLow) || '';
    if (resolved) {
      geomPathById.set(idLow, resolved);
    }
  }

  const features = [];
  const seenNames = new Set();

  for (const feat of CURATED_WATER_FEATURES) {
    features.push(feat);
    const enNorm = normalizeAscii(feat.properties.nameEn);
    const ptNorm = normalizeAscii(feat.properties.title.replace(/\s*\([^)]*\)/g, ''));
    if (enNorm) seenNames.add(enNorm);
    if (ptNorm) seenNames.add(ptNorm);
  }

  const riverEntries = entries
    .filter((ent) => ent && ent.featureType === 'river')
    .sort((a, b) => (b.verseCount || 0) - (a.verseCount || 0));

  const seenGeomId = new Set();
  let extraLinesAdded = 0;

  for (const ent of riverEntries) {
    if (extraLinesAdded >= 35) break;
    const enNorm = normalizeAscii(ent.nameEn);
    const ptNorm = normalizeAscii(ent.namePt);
    if (seenNames.has(enNorm) || seenNames.has(ptNorm)) continue;

    const gids = Array.isArray(ent.primaryGeometryIds) ? ent.primaryGeometryIds : [];
    for (const gid of gids) {
      const low = String(gid || '').toLowerCase();
      if (!low || seenGeomId.has(low)) continue;
      const geoFile = geomPathById.get(low);
      if (!geoFile) continue;

      const lineGeom = readRealRiverLineFromFile(geoFile);
      if (!lineGeom) continue;

      seenGeomId.add(low);
      seenNames.add(enNorm);
      seenNames.add(ptNorm);
      extraLinesAdded++;

      features.push({
        type: 'Feature',
        properties: {
          title: ent.namePt,
          nameEn: ent.nameEn,
          featureType: 'river',
          kind: 'water',
          waterCategory: classifyOpenBibleLinearWater(ent),
          placeIdx: ent.idx
        },
        geometry: lineGeom
      });
      break;
    }
  }

  const counts = { rivers: 0, lakes: 0, seas: 0, oceans: 0, other: 0 };
  for (const f of features) {
    const cat = (f.properties && f.properties.waterCategory) || 'other';
    if (Object.prototype.hasOwnProperty.call(counts, cat)) counts[cat]++;
    else counts.other++;
  }

  const payload = {
    v: 2,
    type: 'FeatureCollection',
    source: 'Hidrografia Bíblica Curada + OpenBible.info LineStrings (CC-BY 4.0)',
    waterCount: features.length,
    counts,
    openBibleLinesAdded: extraLinesAdded,
    features
  };

  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const text = JSON.stringify(payload);
  fs.writeFileSync(outFile, text, 'utf8');

  return {
    count: features.length,
    waterCount: features.length,
    regionCount: 0,
    geoFilesFound: fileMap.size,
    sizeKb: (Buffer.byteLength(text, 'utf8') / 1024).toFixed(1)
  };
}

// ============================================================================
// EXTRAÇÃO DO ÍNDICE REAL DE FOTOS WIKIMEDIA / OPENBIBLE (data/image.jsonl)
// ============================================================================

function extractWikimediaFileFromUrl(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  const m =
    /wikimedia\.org\/wiki\/(?:File|Image):([^?#]+)/i.exec(s) ||
    /wikipedia\.org\/wiki\/(?:File|Image):([^?#]+)/i.exec(s) ||
    /wikimedia\.org\/wiki\/Special:FilePath\/([^?#]+)/i.exec(s);
  if (!m || !m[1]) return '';

  let fileName = m[1].trim();
  try {
    fileName = decodeURIComponent(fileName);
  } catch (err) {
    // Mantém valor original caso contenha % literal
  }
  return fileName.replace(/^File:/i, '').replace(/ /g, '_').trim();
}

function isDirectImageUrl(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!/^https?:\/\//i.test(s)) return false;
  if (/\/wiki\/(?:File|Image):/i.test(s)) return false;
  if (/flickr\.com\/photos\//i.test(s)) return false;
  if (/a\.openbible\.info\/geo\/thumbnails\//i.test(s)) return false;
  if (/upload\.wikimedia\.org\//i.test(s)) return true;
  if (/wikimedia\.org\/wiki\/Special:FilePath\//i.test(s)) return true;
  const noQuery = s.split(/[?#]/)[0].toLowerCase();
  return /\.(?:jpe?g|png|webp|gif)$/i.test(noQuery);
}

function normalizePhotoRecord(imgRec) {
  if (!imgRec || typeof imgRec !== 'object') return null;

  const candidateUrls = [
    imgRec.image_url,
    imgRec.src,
    imgRec.url,
    imgRec.credit_url,
    imgRec.source_url,
    imgRec.wikimedia_url,
    imgRec.thumbnail_url,
    imgRec.thumb
  ].map((v) => String(v || '').trim()).filter(Boolean);

  if (imgRec.urls && typeof imgRec.urls === 'object') {
    for (const v of Object.values(imgRec.urls)) {
      if (typeof v === 'string' && v.trim()) candidateUrls.push(v.trim());
    }
  }

  let wikiFile = '';
  const rawWikiField = String(imgRec.wikimedia_file || '').trim();
  if (rawWikiField) {
    wikiFile = rawWikiField.replace(/^File:/i, '').replace(/ /g, '_').trim();
  }
  if (!wikiFile) {
    for (const u of candidateUrls) {
      const wf = extractWikimediaFileFromUrl(u);
      if (wf) {
        wikiFile = wf;
        break;
      }
    }
  }

  let url = '';
  let thumbUrl = '';

  if (wikiFile) {
    // Converte página HTML da Wikimedia Commons (wiki/File:...) em URL direta de imagem via Special:FilePath
    const encoded = encodeURIComponent(wikiFile);
    url = `https://commons.wikimedia.org/wiki/Special:FilePath/${encoded}?width=960`;
    thumbUrl = `https://commons.wikimedia.org/wiki/Special:FilePath/${encoded}?width=420`;
  } else {
    for (const u of candidateUrls) {
      if (isDirectImageUrl(u)) {
        if (!url) url = u;
        else if (!thumbUrl && u !== url) thumbUrl = u;
      }
    }
  }

  // Nunca grava página HTML nem URL fictícia sem imagem real
  if (!url) return null;
  if (!thumbUrl) thumbUrl = url;

  const credit = String(imgRec.credit || imgRec.author || imgRec.creator || 'Wikimedia Commons').trim();
  const license = String(imgRec.license || 'CC-BY-SA').trim();
  const creditUrl = String(
    imgRec.credit_url ||
    imgRec.source_url ||
    (wikiFile ? `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(wikiFile)}` : '')
  ).trim();

  let caption = '';
  if (typeof imgRec.description === 'string') {
    caption = imgRec.description.trim();
  } else if (imgRec.descriptions && typeof imgRec.descriptions === 'object') {
    const vals = Object.values(imgRec.descriptions).filter((v) => typeof v === 'string' && v.trim());
    if (vals.length) caption = String(vals[0]).trim();
  }
  caption = caption.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);

  return [url, thumbUrl, credit.slice(0, 80), license.slice(0, 40), caption, creditUrl];
}

function collectMediaRefsFromObject(obj, outIds, outInlineObjects) {
  if (!obj || typeof obj !== 'object') return;

  const pushRef = (item) => {
    if (!item) return;
    if (typeof item === 'string') {
      outIds.push(item);
      return;
    }
    if (typeof item === 'object') {
      if (item.image_id) outIds.push(String(item.image_id));
      if (item.id) outIds.push(String(item.id));
      if (item.credit_url || item.url || item.image_url) {
        outInlineObjects.push(item);
      }
    }
  };

  const media = obj.media;
  if (media && typeof media === 'object') {
    pushRef(media.thumbnail);
    for (const listField of [media.images, media.photos, media.other]) {
      for (const item of asArray(listField)) {
        pushRef(item);
      }
    }
  }

  for (const directField of [obj.image_ids, obj.images]) {
    for (const item of asArray(directField)) {
      pushRef(item);
    }
  }
}

export function buildOpenBiblePhotosIndex(imageRows, entries, ancientById, modernById, outFile) {
  const rows = Array.isArray(imageRows) ? imageRows : [];
  if (rows.length) {
    console.log('[build-bible-places] Chaves image[0]:', Object.keys(rows[0]).join(', '));
  }

  const photoTupleById = new Map();
  const photosByTargetId = new Map();
  let sampleResolved = null;

  const registerTargetPhoto = (targetId, photoTuple) => {
    const key = String(targetId || '').trim();
    if (!key || !photoTuple) return;
    let arr = photosByTargetId.get(key);
    if (!arr) {
      arr = [];
      photosByTargetId.set(key, arr);
    }
    if (arr.length < 4 && !arr.some((p) => p[0] === photoTuple[0])) {
      arr.push(photoTuple);
    }
  };

  for (const row of rows) {
    const tuple = normalizePhotoRecord(row);
    if (!tuple) continue;
    if (!sampleResolved) sampleResolved = tuple;
    if (row.id) photoTupleById.set(String(row.id), tuple);

    const directTargets = [
      ...asArray(row.ancient_id),
      ...asArray(row.ancient_ids),
      ...asArray(row.modern_id),
      ...asArray(row.modern_ids),
      ...asArray(row.place_ids),
      ...asArray(row.location_ids)
    ];
    for (const t of directTargets) {
      registerTargetPhoto(t, tuple);
    }

    if (row.descriptions && typeof row.descriptions === 'object') {
      for (const tKey of Object.keys(row.descriptions)) {
        registerTargetPhoto(tKey, tuple);
      }
    }
  }

  const byPlaceIdx = {};
  let totalPhotos = 0;
  let placeCount = 0;

  for (const ent of entries) {
    const collected = [];
    const seenUrls = new Set();
    const pushPhoto = (tuple) => {
      if (!tuple || seenUrls.has(tuple[0]) || collected.length >= 4) return;
      seenUrls.add(tuple[0]);
      collected.push(tuple);
    };

    const lookupIds = [ent.ancientId, ...(ent.allModernIds || [])].filter(Boolean);
    for (const tid of lookupIds) {
      const direct = photosByTargetId.get(String(tid));
      if (direct) {
        for (const t of direct) pushPhoto(t);
      }
    }

    const mediaIds = [];
    const inlineMediaObjs = [];

    const aRec = ent.ancientId ? ancientById.get(ent.ancientId) : null;
    if (aRec) {
      collectMediaRefsFromObject(aRec, mediaIds, inlineMediaObjs);
      const idents = Array.isArray(aRec.identifications) ? aRec.identifications : [];
      if (idents[0]) {
        collectMediaRefsFromObject(idents[0], mediaIds, inlineMediaObjs);
        if (Array.isArray(idents[0].resolutions) && idents[0].resolutions[0]) {
          collectMediaRefsFromObject(idents[0].resolutions[0], mediaIds, inlineMediaObjs);
        }
      }
    }

    for (const mId of ent.allModernIds || []) {
      const mRec = modernById.get(mId);
      if (mRec) {
        collectMediaRefsFromObject(mRec, mediaIds, inlineMediaObjs);
      }
    }

    for (const mid of mediaIds) {
      pushPhoto(photoTupleById.get(mid));
    }
    for (const inlineObj of inlineMediaObjs) {
      pushPhoto(normalizePhotoRecord(inlineObj));
    }

    if (collected.length) {
      byPlaceIdx[String(ent.idx)] = collected;
      ent.photoCount = collected.length;
      totalPhotos += collected.length;
      placeCount++;
    } else {
      ent.photoCount = 0;
    }
  }

  const payload = {
    v: 2,
    source: 'OpenBible.info / Wikimedia Commons (CC-BY 4.0)',
    totalPhotos,
    placeCount,
    byPlaceIdx
  };

  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const text = JSON.stringify(payload);
  fs.writeFileSync(outFile, text, 'utf8');

  console.log(
    `[build-bible-places] Fotos OpenBible válidas (v2): ${totalPhotos} em ${placeCount} locais` +
    (sampleResolved ? ` | amostra="${sampleResolved[0]}"` : '')
  );

  return {
    totalPhotos,
    placeCount,
    sizeKb: (Buffer.byteLength(text, 'utf8') / 1024).toFixed(1)
  };
}

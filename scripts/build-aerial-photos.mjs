// Leveza (18/12/2026): dado de recurso vira modulo de Aplicacoes (.ebapp)
// no tablet, nao embutido no APK. Este script so gera dados quando chamado
// de proposito para montar o modulo: EBAPP_MODULES=1 node scripts/build-aerial-photos.mjs
if (process.env.EBAPP_MODULES !== '1') {
  console.log('[leveza] Geracao embutida desativada; use EBAPP_MODULES=1 para gerar o modulo .ebapp.');
  process.exit(0);
}

import fs from 'node:fs';
import path from 'node:path';

const BASE_PAGE_URL = 'https://www.openbible.info/labs/ai-aerial-photos/';
const OUT_FILE = path.resolve(process.cwd(), 'www/data/aerial-photos-1925.json');

// Regiões para filtro rápido e transferência em lote offline no aplicativo
const AERIAL_REGIONS = [
  { id: 'jerusalem', label: 'Jerusalém e Monte das Oliveiras', icon: '🏛️' },
  { id: 'jericho_road', label: 'Estrada de Jericó e Benjamim', icon: '⛰️' },
  { id: 'judea_south', label: 'Belém, Hebrom e Sefelá', icon: '🌿' },
  { id: 'galilee', label: 'Jezreel, Nazaré e Galileia', icon: '🌊' },
  { id: 'coast', label: 'Fenícia e Costa Mediterrânea', icon: '⛵' },
  { id: 'jericho_dead_sea', label: 'Jericó, Mar Morto e Jordão', icon: '🏜️' },
  { id: 'transjordan_syria', label: 'Transjordânia, Hermom e Damasco', icon: '🗺️' }
];

// Catálogo base das 101 pranchas de Gustaf Dalman (1925) com títulos em português,
// vínculos com locais do gazetteer, coordenadas, rotas bíblicas e capítulos-chave.
const DALMAN_PLATES_CATALOG = [
  { plate: '1', region: 'jerusalem', titlePt: 'Jerusalém e arredores (vista de O-NO)', places: ['Jerusalém', 'Monte das Oliveiras'], lat: 31.7781, lng: 35.2353, routes: ['nt_jesus_passion', 'ot_ark'], refs: [{ book: 19, chapter: 125, verse: 2, label: 'Sl 125:2' }, { book: 42, chapter: 19, verse: 41, label: 'Lc 19:41' }] },
  { plate: '2', region: 'jerusalem', titlePt: 'Jerusalém e arredores (vista de SE)', places: ['Jerusalém', 'Monte Sião'], lat: 31.7781, lng: 35.2353, routes: ['nt_jesus_passion'], refs: [{ book: 10, chapter: 5, verse: 7, label: '2Sm 5:7' }] },
  { plate: '3', region: 'jerusalem', titlePt: 'Jerusalém vista de NE', places: ['Jerusalém'], lat: 31.7781, lng: 35.2353, routes: ['nt_jesus_passion'], refs: [{ book: 16, chapter: 3, verse: 1, label: 'Ne 3:1' }] },
  { plate: '4', region: 'jerusalem', titlePt: 'Jerusalém e subúrbios (vista para E-SE)', places: ['Jerusalém'], lat: 31.7781, lng: 35.2353, routes: ['nt_jesus_passion'], refs: [{ book: 19, chapter: 48, verse: 12, label: 'Sl 48:12–13' }] },
  { plate: '5', region: 'jerusalem', titlePt: 'Jerusalém Antiga (Cidade Velha, vista para SE)', places: ['Jerusalém', 'Gólgota', 'Siloé'], lat: 31.7767, lng: 35.2345, routes: ['nt_jesus_passion', 'ot_ark'], refs: [{ book: 43, chapter: 19, verse: 17, label: 'Jo 19:17–20' }, { book: 43, chapter: 9, verse: 7, label: 'Jo 9:7' }] },
  { plate: '6', region: 'jerusalem', titlePt: 'Esplanada do Templo e Jerusalém (vista para E-SE)', places: ['Jerusalém', 'Monte Moriá', 'Getsêmani'], lat: 31.7781, lng: 35.2353, routes: ['ot_abraham', 'nt_jesus_early', 'nt_jesus_passion'], refs: [{ book: 14, chapter: 3, verse: 1, label: '2Cr 3:1' }, { book: 41, chapter: 13, verse: 1, label: 'Mc 13:1–2' }] },
  { plate: '7', region: 'jerusalem', titlePt: 'Arredores ao sul de Jerusalém (Vale de Hinom e Siloé)', places: ['Jerusalém', 'Siloé'], lat: 31.7685, lng: 35.2350, routes: ['nt_jesus_passion'], refs: [{ book: 24, chapter: 7, verse: 31, label: 'Jr 7:31' }, { book: 43, chapter: 9, verse: 7, label: 'Jo 9:7' }] },
  { plate: '8', region: 'jerusalem', titlePt: 'Subúrbio sul de Jerusalém (Vale de Refaim)', places: ['Jerusalém'], lat: 31.7630, lng: 35.2220, routes: ['ot_david'], refs: [{ book: 10, chapter: 5, verse: 18, label: '2Sm 5:18' }] },
  { plate: '9', region: 'jerusalem', titlePt: 'Subúrbio ocidental interno de Jerusalém', places: ['Jerusalém'], lat: 31.7800, lng: 35.2200, routes: [], refs: [{ book: 12, chapter: 18, verse: 17, label: '2Rs 18:17' }] },
  { plate: '10', region: 'jerusalem', titlePt: 'Subúrbio ocidental externo de Jerusalém', places: ['Jerusalém'], lat: 31.7830, lng: 35.2090, routes: [], refs: [] },
  { plate: '11', region: 'jerusalem', titlePt: 'Todo o setor ocidental de Jerusalém', places: ['Jerusalém'], lat: 31.7810, lng: 35.2140, routes: [], refs: [] },
  { plate: '12', region: 'jerusalem', titlePt: 'Noroeste de Jerusalém', places: ['Jerusalém', 'Mispá'], lat: 31.8050, lng: 35.2050, routes: [], refs: [] },
  { plate: '13', region: 'jerusalem', titlePt: 'Subúrbio norte de Jerusalém (vista para o sul)', places: ['Jerusalém'], lat: 31.7920, lng: 35.2300, routes: ['nt_acts_early'], refs: [{ book: 44, chapter: 8, verse: 1, label: 'At 8:1' }] },
  { plate: '14', region: 'jerusalem', titlePt: 'Norte e noroeste de Jerusalém (Monte Scopus / Nobe)', places: ['Jerusalém', 'Nobe'], lat: 31.7970, lng: 35.2420, routes: ['ot_david'], refs: [{ book: 9, chapter: 21, verse: 1, label: '1Sm 21:1' }, { book: 23, chapter: 10, verse: 32, label: 'Is 10:32' }] },
  { plate: '15', region: 'jerusalem', titlePt: 'Cordilheira do Monte das Oliveiras (vista para o norte)', places: ['Monte das Oliveiras', 'Getsêmani', 'Betânia'], lat: 31.7780, lng: 35.2457, routes: ['nt_jesus_passion'], refs: [{ book: 42, chapter: 19, verse: 29, label: 'Lc 19:29–37' }, { book: 44, chapter: 1, verse: 12, label: 'At 1:12' }] },
  { plate: '16', region: 'jerusalem', titlePt: 'Monte das Oliveiras e Vale de Cedrom', places: ['Monte das Oliveiras', 'Jerusalém', 'Getsêmani'], lat: 31.7775, lng: 35.2420, routes: ['nt_jesus_passion'], refs: [{ book: 10, chapter: 15, verse: 23, label: '2Sm 15:23' }, { book: 43, chapter: 18, verse: 1, label: 'Jo 18:1' }] },
  { plate: '17', region: 'jericho_road', titlePt: 'Estrada de Jericó I — Descida desde Betânia', places: ['Betânia', 'Jerusalém'], lat: 31.7714, lng: 35.2614, routes: ['nt_jesus_passion'], refs: [{ book: 42, chapter: 10, verse: 30, label: 'Lc 10:30' }, { book: 43, chapter: 11, verse: 1, label: 'Jo 11:1' }] },
  { plate: '18', region: 'jericho_road', titlePt: 'Estrada de Jericó II — Subida de Adumim', places: ['Jericó', 'Jerusalém'], lat: 31.8160, lng: 35.3310, routes: ['nt_jesus_passion'], refs: [{ book: 6, chapter: 15, verse: 7, label: 'Js 15:7' }, { book: 42, chapter: 10, verse: 30, label: 'Lc 10:30' }] },
  { plate: '19', region: 'jericho_road', titlePt: 'Estrada de Jericó III — Wadi el-Kelt (Deserto da Judeia)', places: ['Jericó', 'Deserto da Judeia'], lat: 31.8440, lng: 35.3880, routes: ['nt_jesus_passion', 'nt_jesus_early'], refs: [{ book: 19, chapter: 23, verse: 4, label: 'Sl 23:4' }, { book: 42, chapter: 10, verse: 30, label: 'Lc 10:30' }] },
  { plate: '20', region: 'jericho_road', titlePt: 'Estrada de Jericó IV — Descida ao Vale do Jordão', places: ['Jericó', 'Rio Jordão'], lat: 31.8560, lng: 35.4250, routes: ['nt_jesus_passion'], refs: [{ book: 42, chapter: 18, verse: 35, label: 'Lc 18:35' }] },
  { plate: '21', region: 'jericho_road', titlePt: 'Estrada Norte de Jerusalém I — Gibeá de Saul (Tell el-Ful)', places: ['Gibeom', 'Gibeá'], lat: 31.8233, lng: 35.2314, routes: ['ot_david'], refs: [{ book: 9, chapter: 11, verse: 4, label: '1Sm 11:4' }, { book: 9, chapter: 19, verse: 11, label: '1Sm 19:11' }] },
  { plate: '22', region: 'jericho_road', titlePt: 'Estrada Norte II — Ramá (er-Ram) e Bete-Hanina', places: ['Ramá'], lat: 31.8542, lng: 35.2314, routes: ['ot_david'], refs: [{ book: 9, chapter: 7, verse: 17, label: '1Sm 7:17' }, { book: 24, chapter: 31, verse: 15, label: 'Jr 31:15' }] },
  { plate: '23', region: 'jericho_road', titlePt: 'Estrada Norte III — Atarote / Kalandia e Rafat', places: ['Ramá', 'Gibeom'], lat: 31.8680, lng: 35.2200, routes: [], refs: [{ book: 6, chapter: 18, verse: 25, label: 'Js 18:25' }] },
  { plate: '24', region: 'jericho_road', titlePt: 'Estrada Norte IV — Mispá (Tell en-Nasbeh)', places: ['Mispá'], lat: 31.8856, lng: 35.2170, routes: [], refs: [{ book: 9, chapter: 7, verse: 5, label: '1Sm 7:5–12' }, { book: 24, chapter: 40, verse: 6, label: 'Jr 40:6' }] },
  { plate: '25', region: 'jericho_road', titlePt: 'Estrada Norte V — Beerote (el-Bire) e Ramalá', places: ['Betel', 'Mispá'], lat: 31.9080, lng: 35.2170, routes: [], refs: [{ book: 6, chapter: 9, verse: 17, label: 'Js 9:17' }] },
  { plate: '26', region: 'jericho_road', titlePt: 'Estrada Norte VI — Caminho para Betel', places: ['Betel'], lat: 31.9280, lng: 35.2260, routes: ['ot_abraham', 'ot_jacob'], refs: [{ book: 1, chapter: 28, verse: 11, label: 'Gn 28:11' }] },
  { plate: '27', region: 'jericho_road', titlePt: 'Estrada Norte VII — Betel (Beitin)', places: ['Betel', 'Ai'], lat: 31.9419, lng: 35.2219, routes: ['ot_abraham', 'ot_jacob', 'ot_elijah_elisha'], refs: [{ book: 1, chapter: 28, verse: 19, label: 'Gn 28:19' }, { book: 11, chapter: 12, verse: 29, label: '1Rs 12:29' }] },
  { plate: '28', region: 'jericho_road', titlePt: 'Micmás e o desfiladeiro de Wadi es-Suweinit', places: ['Micmás'], lat: 31.8606, lng: 35.2764, routes: [], refs: [{ book: 9, chapter: 14, verse: 1, label: '1Sm 14:1–15' }] },
  { plate: '29', region: 'jericho_road', titlePt: 'Efraim / Ofrá (et-Taiyibe)', places: ['Betel'], lat: 31.9540, lng: 35.3000, routes: ['nt_jesus_passion'], refs: [{ book: 43, chapter: 11, verse: 54, label: 'Jo 11:54' }] },
  { plate: '29a', region: 'jericho_road', titlePt: 'A Rocha de Rimom (Rammun)', places: ['Betel'], lat: 31.9260, lng: 35.2970, routes: [], refs: [{ book: 7, chapter: 20, verse: 45, label: 'Jz 20:45–47' }] },
  { plate: '30', region: 'jericho_road', titlePt: 'Estrada Ocidental de Jerusalém (Quiriate-Jearim / Emaús)', places: ['Jerusalém', 'Quiriate-Jearim', 'Emaús'], lat: 31.8067, lng: 35.1067, routes: ['ot_ark', 'nt_jesus_passion'], refs: [{ book: 9, chapter: 7, verse: 1, label: '1Sm 7:1' }, { book: 42, chapter: 24, verse: 13, label: 'Lc 24:13' }] },
  { plate: '31', region: 'judea_south', titlePt: 'Belém — Setor Norte', places: ['Belém'], lat: 31.7054, lng: 35.2024, routes: ['ot_jacob', 'nt_jesus_early'], refs: [{ book: 8, chapter: 1, verse: 19, label: 'Rt 1:19' }, { book: 42, chapter: 2, verse: 4, label: 'Lc 2:4–7' }] },
  { plate: '32', region: 'judea_south', titlePt: 'Belém — Setor Sul', places: ['Belém'], lat: 31.7010, lng: 35.2040, routes: ['nt_jesus_early'], refs: [{ book: 33, chapter: 5, verse: 2, label: 'Mq 5:2' }, { book: 40, chapter: 2, verse: 1, label: 'Mt 2:1–6' }] },
  { plate: '33', region: 'judea_south', titlePt: 'Belém e o Campo dos Pastores', places: ['Belém'], lat: 31.7080, lng: 35.2250, routes: ['nt_jesus_early'], refs: [{ book: 42, chapter: 2, verse: 8, label: 'Lc 2:8–16' }] },
  { plate: '34', region: 'judea_south', titlePt: 'Tanques de Salomão e el-Khadr', places: ['Belém'], lat: 31.6890, lng: 35.1710, routes: [], refs: [{ book: 21, chapter: 2, verse: 6, label: 'Ec 2:6' }] },
  { plate: '35', region: 'judea_south', titlePt: 'Hebrom e arredores imediatos (Macpela)', places: ['Hebrom'], lat: 31.5247, lng: 35.1107, routes: ['ot_abraham', 'ot_jacob', 'ot_joseph', 'ot_joshua', 'ot_david'], refs: [{ book: 1, chapter: 23, verse: 19, label: 'Gn 23:19' }, { book: 10, chapter: 2, verse: 4, label: '2Sm 2:4' }] },
  { plate: '36', region: 'judea_south', titlePt: 'Hebrom e as montanhas ao sul de Judá', places: ['Hebrom', 'Judeia'], lat: 31.5150, lng: 35.1050, routes: ['ot_abraham', 'ot_david'], refs: [{ book: 4, chapter: 13, verse: 22, label: 'Nm 13:22–24' }] },
  { plate: '37', region: 'judea_south', titlePt: 'Reservatório e aqueduto de Wadi Arrub', places: ['Hebrom', 'Belém'], lat: 31.6220, lng: 35.1380, routes: [], refs: [] },
  { plate: '38', region: 'judea_south', titlePt: 'Descida das montanhas da Judeia (Bab el-Wad)', places: ['Emaús', 'Judeia'], lat: 31.8150, lng: 35.0250, routes: ['nt_jesus_passion'], refs: [] },
  { plate: '39', region: 'judea_south', titlePt: 'Estrada de Jope nas colinas — Emaús-Nicópolis (Latrun)', places: ['Emaús'], lat: 31.8392, lng: 34.9897, routes: ['nt_jesus_passion'], refs: [{ book: 42, chapter: 24, verse: 13, label: 'Lc 24:13–35' }] },
  { plate: '40', region: 'judea_south', titlePt: 'Vale de Aijalom (Yalo)', places: ['Aijalom', 'Gibeom'], lat: 31.8430, lng: 35.0250, routes: ['ot_joshua'], refs: [{ book: 6, chapter: 10, verse: 12, label: 'Js 10:12' }] },
  { plate: '41', region: 'judea_south', titlePt: 'Vale de Soreque — Zorá e Bete-Semes', places: ['Bete-Semes', 'Zorá'], lat: 31.7506, lng: 34.9744, routes: ['ot_ark'], refs: [{ book: 7, chapter: 13, verse: 2, label: 'Jz 13:2' }, { book: 9, chapter: 6, verse: 12, label: '1Sm 6:12–15' }] },
  { plate: '42', region: 'judea_south', titlePt: 'Modiim dos Macabeus (el-Midye)', places: ['Lida'], lat: 31.9330, lng: 34.9960, routes: [], refs: [] },
  { plate: '43', region: 'judea_south', titlePt: 'Borda da planície costeira — Nebalate (Beit Nabala)', places: ['Lida'], lat: 31.9880, lng: 34.9560, routes: [], refs: [{ book: 16, chapter: 11, verse: 34, label: 'Ne 11:34' }] },
  { plate: '44', region: 'judea_south', titlePt: 'Cidade na planície costeira (Ramla / Lida)', places: ['Lida'], lat: 31.9290, lng: 34.8660, routes: ['nt_acts_early'], refs: [{ book: 44, chapter: 9, verse: 32, label: 'At 9:32' }] },
  { plate: '45', region: 'galilee', titlePt: 'Planície de Jezreel I (vista para oeste)', places: ['Jezreel', 'Megido'], lat: 32.5750, lng: 35.2800, routes: ['ot_elijah_elisha'], refs: [{ book: 7, chapter: 6, verse: 33, label: 'Jz 6:33' }, { book: 11, chapter: 18, verse: 45, label: '1Rs 18:45' }] },
  { plate: '46', region: 'galilee', titlePt: 'Planície de Jezreel II (vista para NO)', places: ['Jezreel', 'Suném'], lat: 32.5850, lng: 35.3100, routes: ['ot_elijah_elisha'], refs: [{ book: 12, chapter: 4, verse: 8, label: '2Rs 4:8' }] },
  { plate: '47', region: 'galilee', titlePt: 'Planície de Jezreel III (vista para N-NO)', places: ['Jezreel', 'Monte Tabor'], lat: 32.6000, lng: 35.3300, routes: ['ot_elijah_elisha'], refs: [{ book: 7, chapter: 4, verse: 12, label: 'Jz 4:12–16' }] },
  { plate: '48', region: 'galilee', titlePt: 'Planície de Jezreel IV e Colina de Moré (Naim / Suném)', places: ['Naim', 'Suném', 'Jezreel'], lat: 32.6160, lng: 35.3480, routes: ['nt_jesus_galilee', 'ot_elijah_elisha'], refs: [{ book: 7, chapter: 7, verse: 1, label: 'Jz 7:1' }, { book: 42, chapter: 7, verse: 11, label: 'Lc 7:11' }] },
  { plate: '49', region: 'galilee', titlePt: 'Fonte de Harode (Gideão — Ain Jalud)', places: ['Jezreel', 'Gilboa'], lat: 32.5506, lng: 35.3564, routes: [], refs: [{ book: 7, chapter: 7, verse: 1, label: 'Jz 7:1–7' }] },
  { plate: '50', region: 'galilee', titlePt: 'Nazaré (vista para leste)', places: ['Nazaré', 'Galileia'], lat: 32.7021, lng: 35.2978, routes: ['nt_jesus_early', 'nt_jesus_galilee'], refs: [{ book: 42, chapter: 1, verse: 26, label: 'Lc 1:26' }, { book: 42, chapter: 4, verse: 16, label: 'Lc 4:16–30' }] },
  { plate: '51', region: 'galilee', titlePt: 'Monte Tabor e Galileia Oriental', places: ['Monte Tabor', 'Galileia', 'Naim'], lat: 32.6872, lng: 35.3908, routes: ['nt_jesus_galilee'], refs: [{ book: 7, chapter: 4, verse: 6, label: 'Jz 4:6' }, { book: 40, chapter: 17, verse: 1, label: 'Mt 17:1' }] },
  { plate: '52', region: 'galilee', titlePt: 'Extremo Sul do Mar da Galileia (Saída do Jordão)', places: ['Mar da Galileia', 'Rio Jordão'], lat: 32.7120, lng: 35.5730, routes: ['nt_jesus_galilee'], refs: [{ book: 41, chapter: 4, verse: 35, label: 'Mc 4:35' }] },
  { plate: '53', region: 'galilee', titlePt: 'Margem Oriental do Mar da Galileia (Gadara / Gerasa)', places: ['Mar da Galileia', 'Gadara', 'Decápolis'], lat: 32.8150, lng: 35.6450, routes: ['nt_jesus_galilee'], refs: [{ book: 41, chapter: 5, verse: 1, label: 'Mc 5:1–20' }] },
  { plate: '54', region: 'galilee', titlePt: 'Quinerete, Tabgha e Margem Noroeste (próximo a Cafarnaum)', places: ['Mar da Galileia', 'Cafarnaum', 'Magdala'], lat: 32.8730, lng: 35.5490, routes: ['nt_jesus_galilee', 'nt_jesus_passion'], refs: [{ book: 40, chapter: 4, verse: 13, label: 'Mt 4:13–22' }, { book: 43, chapter: 21, verse: 1, label: 'Jo 21:1–14' }] },
  { plate: '55', region: 'galilee', titlePt: 'Tiberíades e subida ao planalto da Galileia', places: ['Tiberíades', 'Mar da Galileia'], lat: 32.7940, lng: 35.5312, routes: ['nt_jesus_galilee'], refs: [{ book: 43, chapter: 6, verse: 23, label: 'Jo 6:23' }] },
  { plate: '56', region: 'galilee', titlePt: 'Tiberíades vista de cima', places: ['Tiberíades', 'Mar da Galileia'], lat: 32.7940, lng: 35.5312, routes: ['nt_jesus_galilee'], refs: [{ book: 43, chapter: 21, verse: 1, label: 'Jo 21:1' }] },
  { plate: '57', region: 'galilee', titlePt: 'Safed na Alta Galileia ("cidade edificada sobre um monte")', places: ['Galileia'], lat: 32.9646, lng: 35.4960, routes: ['nt_jesus_galilee'], refs: [{ book: 40, chapter: 5, verse: 14, label: 'Mt 5:14' }] },
  { plate: '58', region: 'coast', titlePt: 'Sidom com seu porto e pomares', places: ['Sidom', 'Fenícia'], lat: 33.5606, lng: 35.3758, routes: ['nt_jesus_galilee', 'paul_rome'], refs: [{ book: 40, chapter: 15, verse: 21, label: 'Mt 15:21' }, { book: 44, chapter: 27, verse: 3, label: 'At 27:3' }] },
  { plate: '59', region: 'coast', titlePt: 'Tiro e seu istmo (antiga ilha ligada ao continente)', places: ['Tiro', 'Fenícia'], lat: 33.2705, lng: 35.1966, routes: ['nt_jesus_galilee', 'paul_3'], refs: [{ book: 26, chapter: 26, verse: 3, label: 'Ez 26:3–14' }, { book: 44, chapter: 21, verse: 3, label: 'At 21:3–6' }] },
  { plate: '60', region: 'coast', titlePt: 'Ptolemaida (Aco) e seu porto', places: ['Ptolemaida'], lat: 32.9278, lng: 35.0818, routes: ['paul_3'], refs: [{ book: 7, chapter: 1, verse: 31, label: 'Jz 1:31' }, { book: 44, chapter: 21, verse: 7, label: 'At 21:7' }] },
  { plate: '61', region: 'coast', titlePt: 'Ptolemaida (Aco) e arredores vistos de cima', places: ['Ptolemaida'], lat: 32.9278, lng: 35.0818, routes: ['paul_3'], refs: [{ book: 44, chapter: 21, verse: 7, label: 'At 21:7' }] },
  { plate: '62', region: 'coast', titlePt: 'Ptolemaida (Aco) e planície de Aser (vista de leste)', places: ['Ptolemaida'], lat: 32.9278, lng: 35.0818, routes: ['paul_3'], refs: [] },
  { plate: '63', region: 'coast', titlePt: 'Monte Carmelo e Baía de Haifa (desembocadura do Quisom)', places: ['Monte Carmelo', 'Rio Quisom'], lat: 32.8190, lng: 34.9980, routes: ['ot_elijah_elisha'], refs: [{ book: 11, chapter: 18, verse: 19, label: '1Rs 18:19–40' }] },
  { plate: '64', region: 'coast', titlePt: 'Haifa Oriental e sopé do Carmelo', places: ['Monte Carmelo'], lat: 32.8150, lng: 35.0120, routes: ['ot_elijah_elisha'], refs: [{ book: 11, chapter: 18, verse: 42, label: '1Rs 18:42' }] },
  { plate: '65', region: 'coast', titlePt: 'Cesareia Marítima e as dunas', places: ['Cesareia'], lat: 32.5000, lng: 34.8917, routes: ['nt_acts_early', 'paul_2', 'paul_3', 'paul_rome'], refs: [{ book: 44, chapter: 10, verse: 1, label: 'At 10:1–48' }, { book: 44, chapter: 27, verse: 1, label: 'At 27:1' }] },
  { plate: '66', region: 'coast', titlePt: 'Costa mediterrânea ao sul de Cesareia (Planície de Sarom)', places: ['Cesareia'], lat: 32.4200, lng: 34.8850, routes: ['nt_acts_early'], refs: [{ book: 44, chapter: 9, verse: 35, label: 'At 9:35' }] },
  { plate: '67', region: 'coast', titlePt: 'Jope (Jafa) e arredores', places: ['Jope'], lat: 32.0543, lng: 34.7517, routes: ['nt_acts_early'], refs: [{ book: 32, chapter: 1, verse: 3, label: 'Jn 1:3' }, { book: 44, chapter: 9, verse: 36, label: 'At 9:36–10:23' }] },
  { plate: '68', region: 'coast', titlePt: 'Jope e região costeira vizinha', places: ['Jope'], lat: 32.0543, lng: 34.7517, routes: ['nt_acts_early'], refs: [{ book: 44, chapter: 10, verse: 9, label: 'At 10:9–16' }] },
  { plate: '69', region: 'jericho_dead_sea', titlePt: 'Jericó Herodiana e a estrada para Jerusalém', places: ['Jericó'], lat: 31.8520, lng: 35.4370, routes: ['nt_jesus_passion'], refs: [{ book: 42, chapter: 19, verse: 1, label: 'Lc 19:1–10' }] },
  { plate: '70', region: 'jericho_dead_sea', titlePt: 'Jericó (oásis irrigado no Vale do Jordão)', places: ['Jericó'], lat: 31.8667, lng: 35.4500, routes: ['ot_joshua', 'nt_jesus_passion'], refs: [{ book: 5, chapter: 34, verse: 3, label: 'Dt 34:3' }] },
  { plate: '71', region: 'jericho_dead_sea', titlePt: 'Jericó Antiga (Tell es-Sultan) e Fonte de Eliseu', places: ['Jericó'], lat: 31.8711, lng: 35.4444, routes: ['ot_joshua', 'ot_elijah_elisha'], refs: [{ book: 6, chapter: 6, verse: 1, label: 'Js 6:1–20' }, { book: 12, chapter: 2, verse: 19, label: '2Rs 2:19–22' }] },
  { plate: '72', region: 'jericho_dead_sea', titlePt: 'Monte da Tentação e arredores orientais', places: ['Jericó', 'Deserto da Judeia'], lat: 31.8744, lng: 35.4314, routes: ['nt_jesus_early'], refs: [{ book: 40, chapter: 4, verse: 1, label: 'Mt 4:1–11' }] },
  { plate: '73', region: 'jericho_dead_sea', titlePt: 'Mar Morto e Deserto da Judeia', places: ['Mar Morto', 'Deserto da Judeia'], lat: 31.7100, lng: 35.4600, routes: ['ot_david'], refs: [{ book: 6, chapter: 15, verse: 5, label: 'Js 15:5' }] },
  { plate: '74', region: 'jericho_dead_sea', titlePt: 'Margem Ocidental Central do Mar Morto (região de En-Gedi)', places: ['Mar Morto', 'En-Gedi'], lat: 31.4628, lng: 35.3886, routes: ['ot_david'], refs: [{ book: 9, chapter: 24, verse: 1, label: '1Sm 24:1–22' }] },
  { plate: '75', region: 'jericho_dead_sea', titlePt: 'Margem Ocidental Sul do Mar Morto (Massada / Sodoma)', places: ['Mar Morto', 'Sodoma'], lat: 31.3150, lng: 35.3540, routes: [], refs: [{ book: 1, chapter: 19, verse: 24, label: 'Gn 19:24–28' }] },
  { plate: '76', region: 'jericho_dead_sea', titlePt: 'Península sul do Mar Morto (el-Lisan)', places: ['Mar Morto', 'Moabe'], lat: 31.2500, lng: 35.4700, routes: [], refs: [{ book: 6, chapter: 15, verse: 2, label: 'Js 15:2' }] },
  { plate: '77', region: 'jericho_dead_sea', titlePt: 'Foz do Rio Jordão no Mar Morto', places: ['Rio Jordão', 'Mar Morto'], lat: 31.7660, lng: 35.5460, routes: ['ot_joshua'], refs: [{ book: 6, chapter: 3, verse: 16, label: 'Js 3:16' }] },
  { plate: '78', region: 'jericho_dead_sea', titlePt: 'Local do Batismo no Rio Jordão (Vau de Hajla / Betânia)', places: ['Rio Jordão', 'Jericó'], lat: 31.8367, lng: 35.5469, routes: ['nt_jesus_early', 'ot_joshua', 'ot_elijah_elisha'], refs: [{ book: 40, chapter: 3, verse: 13, label: 'Mt 3:13–17' }, { book: 43, chapter: 1, verse: 28, label: 'Jo 1:28' }] },
  { plate: '79', region: 'jericho_dead_sea', titlePt: 'Vale do Jordão próximo a Jericó (Gilgal)', places: ['Rio Jordão', 'Jericó', 'Gilgal'], lat: 31.8750, lng: 35.5450, routes: ['ot_joshua'], refs: [{ book: 6, chapter: 4, verse: 19, label: 'Js 4:19' }] },
  { plate: '80', region: 'jericho_dead_sea', titlePt: 'Vale do Jordão ao norte de Jericó', places: ['Rio Jordão'], lat: 31.9300, lng: 35.5450, routes: [], refs: [] },
  { plate: '81', region: 'jericho_dead_sea', titlePt: 'O Rio Jordão na ponte de Jericó (Vau de Roraniye)', places: ['Rio Jordão', 'Jericó'], lat: 31.8740, lng: 35.5420, routes: ['ot_joshua'], refs: [{ book: 6, chapter: 3, verse: 14, label: 'Js 3:14–17' }] },
  { plate: '82', region: 'jericho_dead_sea', titlePt: 'O Rio Jordão e Wadi el-Mellaha', places: ['Rio Jordão'], lat: 31.9850, lng: 35.5450, routes: [], refs: [] },
  { plate: '83', region: 'jericho_dead_sea', titlePt: 'O Rio Jordão ao sul de Adã (onde as águas pararam)', places: ['Rio Jordão'], lat: 32.0900, lng: 35.5500, routes: ['ot_joshua'], refs: [{ book: 6, chapter: 3, verse: 16, label: 'Js 3:16' }] },
  { plate: '84', region: 'transjordan_syria', titlePt: 'Confluência do Rio Jordão com o Rio Jaboque (Peniel / Sucote)', places: ['Rio Jordão', 'Peniel', 'Sucote'], lat: 32.1100, lng: 35.5560, routes: ['ot_jacob'], refs: [{ book: 1, chapter: 32, verse: 22, label: 'Gn 32:22–30' }, { book: 1, chapter: 33, verse: 17, label: 'Gn 33:17' }] },
  { plate: '85', region: 'transjordan_syria', titlePt: 'Vale do Jordão e Montanhas de Gileade (Ajlun)', places: ['Gileade', 'Rio Jordão'], lat: 32.3333, lng: 35.7500, routes: ['ot_jacob', 'ot_elijah_elisha'], refs: [{ book: 1, chapter: 31, verse: 21, label: 'Gn 31:21' }] },
  { plate: '86', region: 'transjordan_syria', titlePt: 'Fortaleza de Ajlun nos montes de Gileade', places: ['Gileade'], lat: 32.3250, lng: 35.7270, routes: [], refs: [] },
  { plate: '87', region: 'transjordan_syria', titlePt: 'Montanhas de Gileade e es-Salt', places: ['Gileade', 'Pereia'], lat: 32.0390, lng: 35.7270, routes: ['nt_jesus_passion'], refs: [{ book: 24, chapter: 8, verse: 22, label: 'Jr 8:22' }] },
  { plate: '88', region: 'transjordan_syria', titlePt: 'es-Salt e arredores em Gileade', places: ['Gileade'], lat: 32.0390, lng: 35.7270, routes: [], refs: [] },
  { plate: '89', region: 'transjordan_syria', titlePt: 'Rabá de Amom (Filadélfia / atual Amã)', places: ['Amom'], lat: 31.9539, lng: 35.9106, routes: [], refs: [{ book: 10, chapter: 11, verse: 1, label: '2Sm 11:1' }, { book: 10, chapter: 12, verse: 26, label: '2Sm 12:26–29' }] },
  { plate: '90', region: 'transjordan_syria', titlePt: 'Cidadela de Rabá de Amom', places: ['Amom'], lat: 31.9540, lng: 35.9350, routes: [], refs: [{ book: 24, chapter: 49, verse: 2, label: 'Jr 49:2' }] },
  { plate: '91', region: 'transjordan_syria', titlePt: 'Gerasa I — Metade Norte (Decápolis)', places: ['Gadara', 'Decápolis'], lat: 32.2810, lng: 35.8910, routes: ['nt_jesus_galilee'], refs: [{ book: 41, chapter: 5, verse: 1, label: 'Mc 5:1–20' }] },
  { plate: '92', region: 'transjordan_syria', titlePt: 'Gerasa II — Metade Sul (Colunata e Praça Oval)', places: ['Gadara', 'Decápolis'], lat: 32.2770, lng: 35.8910, routes: ['nt_jesus_galilee'], refs: [{ book: 41, chapter: 7, verse: 31, label: 'Mc 7:31' }] },
  { plate: '93', region: 'transjordan_syria', titlePt: 'Gerasa III — Arco Triunfal e Hipódromo', places: ['Gadara', 'Decápolis'], lat: 32.2720, lng: 35.8910, routes: ['nt_jesus_galilee'], refs: [] },
  { plate: '94', region: 'transjordan_syria', titlePt: 'Cordilheira do Monte Hermom', places: ['Monte Hermom'], lat: 33.4162, lng: 35.8570, routes: ['nt_jesus_galilee'], refs: [{ book: 19, chapter: 133, verse: 3, label: 'Sl 133:3' }, { book: 40, chapter: 17, verse: 1, label: 'Mt 17:1' }] },
  { plate: '95', region: 'transjordan_syria', titlePt: 'Cume de Basã / Haurã coberto de neve', places: ['Basã'], lat: 32.6500, lng: 36.6800, routes: [], refs: [{ book: 19, chapter: 68, verse: 15, label: 'Sl 68:15' }] },
  { plate: '96', region: 'transjordan_syria', titlePt: 'Vulcão na borda do planalto de Haurã / Basã', places: ['Basã'], lat: 32.7200, lng: 36.6200, routes: [], refs: [] },
  { plate: '97', region: 'transjordan_syria', titlePt: 'Depressão do Rio Barada (Abana), Antilíbano e Líbano', places: ['Damasco', 'Líbano'], lat: 33.5800, lng: 36.1200, routes: ['ot_elijah_elisha'], refs: [{ book: 12, chapter: 5, verse: 12, label: '2Rs 5:12' }] },
  { plate: '98', region: 'transjordan_syria', titlePt: 'Damasco e seu oásis de pomares', places: ['Damasco', 'Síria'], lat: 33.5138, lng: 36.2765, routes: ['nt_acts_early', 'ot_elijah_elisha'], refs: [{ book: 44, chapter: 9, verse: 1, label: 'At 9:1–25' }, { book: 47, chapter: 11, verse: 32, label: '2Co 11:32' }] },
  { plate: '99', region: 'transjordan_syria', titlePt: 'Vale do Rio Litani (Leontes) I e Montes do Líbano', places: ['Líbano', 'Fenícia'], lat: 33.3600, lng: 35.4800, routes: [], refs: [{ book: 11, chapter: 5, verse: 6, label: '1Rs 5:6' }] },
  { plate: '100', region: 'transjordan_syria', titlePt: 'Vale do Rio Litani (Leontes) II e Montes do Líbano', places: ['Líbano', 'Fenícia'], lat: 33.3300, lng: 35.3800, routes: [], refs: [{ book: 19, chapter: 29, verse: 5, label: 'Sl 29:5' }] }
];

function resolveUrl(rel, base = BASE_PAGE_URL) {
  const clean = String(rel || '').trim();
  if (!clean) return '';
  if (/^data:/i.test(clean)) return '';
  try {
    return new URL(clean, base).href;
  } catch (err) {
    return '';
  }
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function stripTags(html) {
  return decodeHtmlEntities(String(html || '').replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizePlateId(raw) {
  const m = /([0-9]{1,3}[a-z]?)/i.exec(String(raw || ''));
  if (!m) return '';
  return m[1].replace(/^0+(?=\d)/, '').toLowerCase();
}

function normalizeGridKey(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[–—−]/g, '-')
    .replace(/\s+/g, '')
    .trim();
}

async function fetchTextSafe(url, timeoutMs = 45000) {
  const resp = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'User-Agent': 'EstudoBiblicoApp-Builder/1.0' }
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status} em ${url}`);
  return resp.text();
}

function parseAttrMap(tagStr) {
  const map = {};
  const re = /([a-zA-Z0-9:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  let m;
  while ((m = re.exec(tagStr)) !== null) {
    const key = m[1].toLowerCase();
    const val = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : m[4]);
    map[key] = decodeHtmlEntities(val || '');
  }
  return map;
}

function computePolygonBbox(pointsStr) {
  const nums = String(pointsStr || '').match(/-?\d+(?:\.\d+)?/g);
  if (!nums || nums.length < 4) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i + 1 < nums.length; i += 2) {
    const x = Number(nums[i]);
    const y = Number(nums[i + 1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  if (!Number.isFinite(minX) || !Number.isFinite(maxX)) return null;
  return { x: minX, y: minY, w: Math.max(0, maxX - minX), h: Math.max(0, maxY - minY) };
}

function computePathBbox(dStr) {
  // Estima bounding box a partir dos comandos absolutos/relativos de um path SVG
  const tokens = String(dStr || '').match(/[a-zA-Z]|-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi);
  if (!tokens || tokens.length < 3) return null;

  let cx = 0;
  let cy = 0;
  let startX = 0;
  let startY = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const track = (x, y) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  let cmd = '';
  let i = 0;
  const nextNum = () => Number(tokens[i++]);

  while (i < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[i])) {
      cmd = tokens[i++];
      if (cmd === 'Z' || cmd === 'z') {
        cx = startX;
        cy = startY;
      }
      continue;
    }

    if (cmd === 'M' || cmd === 'L' || cmd === 'T') {
      const x = nextNum();
      const y = nextNum();
      cx = x;
      cy = y;
      if (cmd === 'M') {
        startX = x;
        startY = y;
        cmd = 'L';
      }
      track(cx, cy);
    } else if (cmd === 'm' || cmd === 'l' || cmd === 't') {
      const dx = nextNum();
      const dy = nextNum();
      cx += dx;
      cy += dy;
      if (cmd === 'm') {
        startX = cx;
        startY = cy;
        cmd = 'l';
      }
      track(cx, cy);
    } else if (cmd === 'H') {
      cx = nextNum();
      track(cx, cy);
    } else if (cmd === 'h') {
      cx += nextNum();
      track(cx, cy);
    } else if (cmd === 'V') {
      cy = nextNum();
      track(cx, cy);
    } else if (cmd === 'v') {
      cy += nextNum();
      track(cx, cy);
    } else if (cmd === 'C') {
      const x1 = nextNum();
      const y1 = nextNum();
      const x2 = nextNum();
      const y2 = nextNum();
      const x = nextNum();
      const y = nextNum();
      track(x1, y1);
      track(x2, y2);
      cx = x;
      cy = y;
      track(cx, cy);
    } else if (cmd === 'c') {
      const dx1 = nextNum();
      const dy1 = nextNum();
      const dx2 = nextNum();
      const dy2 = nextNum();
      const dx = nextNum();
      const dy = nextNum();
      track(cx + dx1, cy + dy1);
      track(cx + dx2, cy + dy2);
      cx += dx;
      cy += dy;
      track(cx, cy);
    } else if (cmd === 'S' || cmd === 'Q') {
      const x1 = nextNum();
      const y1 = nextNum();
      const x = nextNum();
      const y = nextNum();
      track(x1, y1);
      cx = x;
      cy = y;
      track(cx, cy);
    } else if (cmd === 's' || cmd === 'q') {
      const dx1 = nextNum();
      const dy1 = nextNum();
      const dx = nextNum();
      const dy = nextNum();
      track(cx + dx1, cy + dy1);
      cx += dx;
      cy += dy;
      track(cx, cy);
    } else if (cmd === 'A' || cmd === 'a') {
      i += 5; // rx, ry, rot, largeArc, sweep
      const x = nextNum();
      const y = nextNum();
      cx = cmd === 'A' ? x : cx + x;
      cy = cmd === 'A' ? y : cy + y;
      track(cx, cy);
    } else {
      i++;
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(maxX)) return null;
  return { x: minX, y: minY, w: Math.max(0, maxX - minX), h: Math.max(0, maxY - minY) };
}

function extractRegionsFromSvg(svgHtml) {
  if (!svgHtml) return { viewBox: null, regions: [] };

  // Remove definições internas de máscaras, filtros e clipPaths para nunca capturar fundos
  const cleanedSvg = String(svgHtml)
    .replace(/<defs\b[^>]*>[\s\S]*?<\/defs>/gi, '')
    .replace(/<mask\b[^>]*>[\s\S]*?<\/mask>/gi, '')
    .replace(/<clipPath\b[^>]*>[\s\S]*?<\/clipPath>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');

  const svgOpenM = /<svg\b([^>]*)>/i.exec(cleanedSvg);
  const svgAttrs = svgOpenM ? parseAttrMap(svgOpenM[1]) : {};

  let viewBox = null;
  if (svgAttrs.viewbox) {
    const nums = svgAttrs.viewbox.trim().split(/[\s,]+/).map(Number);
    if (nums.length === 4 && nums.every(Number.isFinite) && nums[2] > 0 && nums[3] > 0) {
      viewBox = { x: nums[0], y: nums[1], w: nums[2], h: nums[3] };
    }
  }
  if (!viewBox && svgAttrs.width && svgAttrs.height) {
    const w = Number(String(svgAttrs.width).replace(/px$/i, ''));
    const h = Number(String(svgAttrs.height).replace(/px$/i, ''));
    if (Number.isFinite(w) && Number.isFinite(h) && w > 40 && h > 40) {
      viewBox = { x: 0, y: 0, w, h };
    }
  }

  const regions = [];
  const elemRe = /<(polygon|path|rect|ellipse|circle)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/gi;
  let m;
  let seq = 0;

  while ((m = elemRe.exec(cleanedSvg)) !== null) {
    const tag = m[1].toLowerCase();
    const attrs = parseAttrMap(m[2]);
    const innerHtml = m[3] || '';

    // Descarta explicitamente retângulos de fundo em porcentagem (ex.: width="100%")
    if (tag === 'rect' && (String(attrs.width || '').includes('%') || String(attrs.height || '').includes('%'))) {
      continue;
    }

    const titleM = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(innerHtml);
    const innerTitle = titleM ? stripTags(titleM[1]) : '';

    const rawId = attrs['data-region'] || attrs['data-ref'] || attrs['data-grid'] || attrs['data-key'] || attrs['data-id'] || attrs.id || '';
    const id = String(rawId || `r${++seq}`).trim();
    const label = String(attrs['data-label'] || attrs['data-title'] || attrs['aria-label'] || attrs.title || innerTitle || '').trim();
    const gridRef = String(attrs['data-grid'] || attrs['data-ref'] || attrs['data-region'] || '').trim();

    const rec = { id, tag };
    if (label) rec.label = label;
    if (gridRef) rec.gridRef = gridRef;

    let bbox = null;
    if (tag === 'polygon' && attrs.points) {
      rec.points = attrs.points.trim();
      bbox = computePolygonBbox(rec.points);
    } else if (tag === 'path' && attrs.d) {
      rec.d = attrs.d.trim();
      bbox = computePathBbox(rec.d);
    } else if (tag === 'rect' && attrs.x !== undefined && attrs.width) {
      rec.x = Number(attrs.x);
      rec.y = Number(attrs.y || 0);
      rec.w = Number(attrs.width);
      rec.h = Number(attrs.height || 0);
      if (!Number.isFinite(rec.w) || !Number.isFinite(rec.h) || rec.w <= 0 || rec.h <= 0) continue;
      bbox = { x: rec.x, y: rec.y, w: rec.w, h: rec.h };
    } else if (tag === 'ellipse' && attrs.cx !== undefined) {
      rec.cx = Number(attrs.cx);
      rec.cy = Number(attrs.cy || 0);
      rec.rx = Number(attrs.rx || 0);
      rec.ry = Number(attrs.ry || 0);
      if (!Number.isFinite(rec.rx) || !Number.isFinite(rec.ry) || rec.rx <= 0 || rec.ry <= 0) continue;
      bbox = { x: rec.cx - rec.rx, y: rec.cy - rec.ry, w: rec.rx * 2, h: rec.ry * 2 };
    } else if (tag === 'circle' && attrs.cx !== undefined) {
      rec.cx = Number(attrs.cx);
      rec.cy = Number(attrs.cy || 0);
      rec.r = Number(attrs.r || 0);
      if (!Number.isFinite(rec.r) || rec.r <= 0) continue;
      bbox = { x: rec.cx - rec.r, y: rec.cy - rec.r, w: rec.r * 2, h: rec.r * 2 };
    } else {
      continue;
    }

    // Descarta formas que cubram >= 78% da imagem (típicas de máscaras/fundos inteiros)
    if (viewBox && bbox) {
      const vbArea = viewBox.w * viewBox.h;
      const shapeArea = bbox.w * bbox.h;
      if (vbArea > 0 && shapeArea / vbArea >= 0.78) {
        continue;
      }
    }

    regions.push(rec);
  }

  return { viewBox, regions };
}

function extractInlineGridRefs(sectionHtml) {
  const refs = [];
  const seen = new Set();
  const re = /<(?:a|button|span)\b([^>]*data-(?:region|ref|grid|key)[^>]*)>([\s\S]*?)<\/(?:a|button|span)>/gi;
  let m;
  while ((m = re.exec(sectionHtml)) !== null) {
    const attrs = parseAttrMap(m[1]);
    const key = String(attrs['data-region'] || attrs['data-ref'] || attrs['data-grid'] || attrs['data-key'] || '').trim();
    const text = stripTags(m[2]);
    if (!key || seen.has(`${key}|${text}`)) continue;
    seen.add(`${key}|${text}`);
    refs.push({ key, text: text || key });
  }
  return refs;
}

function extractContextualLabelsFromDescription(description) {
  // Procura padrões como "Tell el-Ful (7 k)", "Sho'fat (4, 5 ab)", "Khirbet es-Soma' (3 f)"
  const map = new Map();
  const plain = String(description || '');
  if (!plain) return map;

  const parenRe = /([^.?!;:\n]{4,75}?)\s*\(\s*(?:as far as\s+)?(\d{1,2}(?:\s*[,–-]\s*\d{1,2})*\s*[a-p]{1,2}(?:\s*[–-]\s*\d{0,2}\s*[a-p]{1,2})?)\s*\)/gi;
  let m;
  while ((m = parenRe.exec(plain)) !== null) {
    const rawBefore = String(m[1] || '').trim();
    const rawGrid = String(m[2] || '').trim();
    const key = normalizeGridKey(rawGrid);
    if (!key || map.has(key)) continue;

    // Limpa preposições/artigos soltos no início para manter um rótulo curto e legível
    const cleaned = rawBefore
      .replace(/^.*?(?:,\s*|\bof\s+|\bthe\s+|\bto\s+|\bnear\s+|\bat\s+|\bin\s+|\bon\s+|\bby\s+|\band\s+|\bis\s+|\bare\s+)/i, '')
      .replace(/^[\s,;:"'–-]+|[\s,;:"'–-]+$/g, '')
      .trim();

    const finalLbl = (cleaned.length >= 3 && cleaned.length <= 46)
      ? cleaned
      : rawBefore.slice(-42).replace(/^[^A-Za-z0-9]+/, '').trim();

    if (finalLbl.length >= 3) {
      map.set(key, finalLbl);
    }
  }
  return map;
}

function extractPlateDataFromHtmlChunk(chunkHtml, pageUrl) {
  const out = {
    titleEn: '',
    restoredUrl: '',
    originalUrl: '',
    thumbUrl: '',
    description: '',
    flightMeta: {},
    viewBox: null,
    regions: [],
    gridLinks: []
  };

  const hM = /<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/i.exec(chunkHtml);
  if (hM) {
    out.titleEn = stripTags(hM[1]);
  }

  // Coleta imagens (restaurada e original de 1925) e dimensões naturais se presentes
  const imgRe = /<img\b([^>]*)>/gi;
  const imgMatches = [];
  let im;
  while ((im = imgRe.exec(chunkHtml)) !== null) {
    imgMatches.push(parseAttrMap(im[1]));
  }

  let imgDims = null;
  for (const attrs of imgMatches) {
    const src = resolveUrl(attrs.src || attrs['data-src'] || '', pageUrl);
    const altLow = String(attrs.alt || attrs.class || '').toLowerCase();
    const origAttr = resolveUrl(attrs['data-original'] || attrs['data-orig'] || attrs['data-scan'] || '', pageUrl);
    const restAttr = resolveUrl(attrs['data-restored'] || attrs['data-ai'] || '', pageUrl);

    if (!imgDims && attrs.width && attrs.height) {
      const iw = Number(attrs.width);
      const ih = Number(attrs.height);
      if (Number.isFinite(iw) && Number.isFinite(ih) && iw > 120 && ih > 120) {
        imgDims = { x: 0, y: 0, w: iw, h: ih };
      }
    }

    if (restAttr && !out.restoredUrl) out.restoredUrl = restAttr;
    if (origAttr && !out.originalUrl) out.originalUrl = origAttr;

    if (src) {
      if (/orig|scan|1925|raw/.test(src.toLowerCase()) || /orig|scan/.test(altLow)) {
        if (!out.originalUrl) out.originalUrl = src;
      } else if (!out.restoredUrl) {
        out.restoredUrl = src;
      } else if (!out.originalUrl && src !== out.restoredUrl) {
        out.originalUrl = src;
      }
    }
  }

  // Também checa atributos data-* em containers <figure> / <div>
  const containerRe = /<(?:figure|div|section)\b([^>]*data-(?:original|restored|regions|plate)[^>]*)>/gi;
  let cm;
  while ((cm = containerRe.exec(chunkHtml)) !== null) {
    const attrs = parseAttrMap(cm[1]);
    if (attrs['data-original'] && !out.originalUrl) {
      out.originalUrl = resolveUrl(attrs['data-original'], pageUrl);
    }
    if (attrs['data-restored'] && !out.restoredUrl) {
      out.restoredUrl = resolveUrl(attrs['data-restored'], pageUrl);
    }
    if (attrs['data-regions'] && !out.regions.length) {
      try {
        const parsedReg = JSON.parse(attrs['data-regions']);
        if (Array.isArray(parsedReg)) {
          out.regions = parsedReg;
        }
      } catch (err) {
        // Ignora se não for JSON direto
      }
    }
  }

  // Inspeciona todos os <svg> do bloco e escolhe o que realmente contém marcações de regiões (ignorando ícones)
  const svgRe = /<svg\b[^>]*>[\s\S]*?<\/svg>/gi;
  let sm;
  let bestSvg = null;
  while ((sm = svgRe.exec(chunkHtml)) !== null) {
    const parsedSvg = extractRegionsFromSvg(sm[0]);
    if (!parsedSvg.regions.length) continue;
    // Ignora SVGs minúsculos de interface (ex.: setas/ícones 24x24)
    if (parsedSvg.viewBox && parsedSvg.viewBox.w <= 48 && parsedSvg.viewBox.h <= 48 && parsedSvg.regions.length <= 3) {
      continue;
    }
    if (!bestSvg || parsedSvg.regions.length > bestSvg.regions.length) {
      bestSvg = parsedSvg;
    }
  }
  if (bestSvg) {
    out.viewBox = bestSvg.viewBox || imgDims || null;
    out.regions = bestSvg.regions;
  } else if (imgDims) {
    out.viewBox = imgDims;
  }

  // Links de grade clicáveis dentro do texto explicativo (ex.: 13-15c, 7 k)
  out.gridLinks = extractInlineGridRefs(chunkHtml);

  // Parágrafos descritivos de Gustaf Dalman
  const paras = [];
  const pRe = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
  let pm;
  while ((pm = pRe.exec(chunkHtml)) !== null) {
    const txt = stripTags(pm[1]);
    if (txt && txt.length >= 12) {
      paras.push(txt);
    }
  }
  if (paras.length) {
    out.description = paras.join('\n\n').slice(0, 2600);
  }

  // Enriquece rótulos das regiões usando os nomes de locais no texto de Dalman
  if (out.regions.length && out.description) {
    const ctxLabels = extractContextualLabelsFromDescription(out.description);
    for (const r of out.regions) {
      if (r.label && r.label !== r.id && r.label !== r.gridRef) continue;
      const k = normalizeGridKey(r.gridRef || r.id);
      if (k && ctxLabels.has(k)) {
        r.label = ctxLabels.get(k);
      }
    }
  }

  // Metadados de voo comuns nos cabeçalhos de Dalman (No./FN, Data, Altitude com vírgula, Direção)
  const plainAll = stripTags(chunkHtml);
  const fnM = /\bNo\.?\s*(\d+[a-z]?)\b/i.exec(plainAll);
  if (fnM) out.flightMeta.fn = fnM[1];

  const altM = /altitude\s+([\d,.]+)\s*m(?:etres|eters)?\b/i.exec(plainAll) ||
    /\b(\d{1,2},\d{3}|\d{3,4})\s*m(?:etres|eters)?\b/i.exec(plainAll);
  if (altM) {
    const altVal = Number(String(altM[1]).replace(/,/g, ''));
    if (Number.isFinite(altVal) && altVal >= 50 && altVal <= 15000) {
      out.flightMeta.altitudeM = Math.round(altVal);
    }
  }

  const dateM = /\b(\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+191[78](?:,\s*\d{1,2}:\d{2})?)/i.exec(plainAll);
  if (dateM) out.flightMeta.date = dateM[1];

  const dirM = /View toward (?:the )?([a-z-]+)|from (?:the )?([a-z-]+)/i.exec(out.titleEn || plainAll.slice(0, 260));
  if (dirM) out.flightMeta.direction = (dirM[1] || dirM[2] || '').trim();

  return out;
}

function absorbExternalJsonRegions(jsonObj, extractedByPlate, baseUrl) {
  if (!jsonObj || typeof jsonObj !== 'object') return 0;
  let absorbed = 0;

  const absorbOne = (plateKey, rec) => {
    const pid = normalizePlateId(plateKey);
    if (!pid || !rec || typeof rec !== 'object') return;
    let target = extractedByPlate.get(pid);
    if (!target) {
      target = { titleEn: '', restoredUrl: '', originalUrl: '', thumbUrl: '', description: '', flightMeta: {}, viewBox: null, regions: [], gridLinks: [] };
      extractedByPlate.set(pid, target);
    }

    if (rec.restored && !target.restoredUrl) target.restoredUrl = resolveUrl(rec.restored, baseUrl);
    if (rec.original && !target.originalUrl) target.originalUrl = resolveUrl(rec.original, baseUrl);
    if (rec.image && !target.restoredUrl) target.restoredUrl = resolveUrl(rec.image, baseUrl);

    if (rec.viewBox && !target.viewBox) {
      if (typeof rec.viewBox === 'string') {
        const nums = rec.viewBox.trim().split(/[\s,]+/).map(Number);
        if (nums.length === 4 && nums.every(Number.isFinite) && nums[2] > 0 && nums[3] > 0) {
          target.viewBox = { x: nums[0], y: nums[1], w: nums[2], h: nums[3] };
        }
      } else if (typeof rec.viewBox === 'object' && Number(rec.viewBox.w) > 0 && Number(rec.viewBox.h) > 0) {
        target.viewBox = rec.viewBox;
      }
    }
    if (!target.viewBox && rec.width && rec.height) {
      const rw = Number(rec.width);
      const rh = Number(rec.height);
      if (Number.isFinite(rw) && Number.isFinite(rh) && rw > 0 && rh > 0) {
        target.viewBox = { x: 0, y: 0, w: rw, h: rh };
      }
    }

    const rawRegions = Array.isArray(rec.regions)
      ? rec.regions
      : (Array.isArray(rec) ? rec : (rec.boxes || rec.polygons || rec.areas || null));

    if (Array.isArray(rawRegions) && rawRegions.length && !target.regions.length) {
      target.regions = rawRegions;
      absorbed++;
    } else if (rawRegions && typeof rawRegions === 'object' && !Array.isArray(rawRegions) && !target.regions.length) {
      const list = [];
      for (const [rKey, rVal] of Object.entries(rawRegions)) {
        if (!rVal || typeof rVal !== 'object') continue;
        list.push({ id: rKey, gridRef: rKey, ...rVal });
      }
      if (list.length) {
        target.regions = list;
        absorbed++;
      }
    }
  };

  if (Array.isArray(jsonObj)) {
    for (const item of jsonObj) {
      if (item && typeof item === 'object') {
        absorbOne(item.plate || item.id || item.number || '', item);
      }
    }
  } else {
    for (const [k, v] of Object.entries(jsonObj)) {
      if (/^(?:plate[-_\s]?)?\d{1,3}a?$/i.test(k)) {
        absorbOne(k, v);
      } else if (k === 'plates' && v && typeof v === 'object') {
        absorbed += absorbExternalJsonRegions(v, extractedByPlate, baseUrl);
      }
    }
  }
  return absorbed;
}

async function scrapeDalmanSite() {
  const extractedByPlate = new Map();
  let mainHtml = '';
  try {
    console.log(`[build-aerial-photos] Baixando página principal: ${BASE_PAGE_URL}`);
    mainHtml = await fetchTextSafe(BASE_PAGE_URL, 60000);
    console.log(`[build-aerial-photos] HTML principal carregado (${(Buffer.byteLength(mainHtml, 'utf8') / 1024).toFixed(1)} KB).`);
  } catch (err) {
    console.warn(`::warning::[build-aerial-photos] Falha ao acessar ${BASE_PAGE_URL}: ${err && err.message ? err.message : String(err)}`);
    return extractedByPlate;
  }

  // 1. Descobre scripts e arquivos JSON referenciados na página
  const assetUrls = new Set();
  const scriptRe = /<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;
  let sm;
  while ((sm = scriptRe.exec(mainHtml)) !== null) {
    const abs = resolveUrl(sm[1], BASE_PAGE_URL);
    if (abs && abs.startsWith('https://www.openbible.info/')) assetUrls.add(abs);
  }
  const fetchJsonRe = /["']([^"']+\.json(?:\?[^"']*)?)["']/gi;
  let jm;
  while ((jm = fetchJsonRe.exec(mainHtml)) !== null) {
    const abs = resolveUrl(jm[1], BASE_PAGE_URL);
    if (abs && abs.startsWith('https://www.openbible.info/')) assetUrls.add(abs);
  }

  const inlineJsonRe = /<script\b[^>]*type\s*=\s*["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let ijm;
  while ((ijm = inlineJsonRe.exec(mainHtml)) !== null) {
    try {
      const parsed = JSON.parse(ijm[1]);
      absorbExternalJsonRegions(parsed, extractedByPlate, BASE_PAGE_URL);
    } catch (err) {
      // Ignora JSON inválido
    }
  }

  // 2. Procura se as pranchas estão inline no HTML principal por id="plate-..."
  const plateAnchorPositions = [];
  const anchorRe = /<(?:section|article|div|figure|h2|h3)\b[^>]*\bid\s*=\s*["'](plate[-_]?(\d{1,3}a?))["'][^>]*>/gi;
  let am;
  while ((am = anchorRe.exec(mainHtml)) !== null) {
    const pid = normalizePlateId(am[2]);
    if (pid) plateAnchorPositions.push({ pid, index: am.index });
  }

  if (plateAnchorPositions.length >= 20) {
    console.log(`[build-aerial-photos] Detectadas ${plateAnchorPositions.length} pranchas inline no HTML principal.`);
    for (let i = 0; i < plateAnchorPositions.length; i++) {
      const start = plateAnchorPositions[i].index;
      const end = i + 1 < plateAnchorPositions.length
        ? plateAnchorPositions[i + 1].index
        : Math.min(mainHtml.length, start + 35000);
      const chunk = mainHtml.slice(start, end);
      const data = extractPlateDataFromHtmlChunk(chunk, BASE_PAGE_URL);
      extractedByPlate.set(plateAnchorPositions[i].pid, data);
    }
  } else {
    // 3. Caso cada prancha esteja em subpágina, coleta os links do sumário
    const plateLinks = new Map();
    const linkRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
    let lm;
    while ((lm = linkRe.exec(mainHtml)) !== null) {
      const attrs = parseAttrMap(lm[1]);
      const href = String(attrs.href || '').trim();
      const text = stripTags(lm[2]);
      if (!href || href.startsWith('#')) continue;
      const pm = /\bPlate\s+(\d{1,3}a?)\b/i.exec(text) || /plate[-_/]?(\d{1,3}a?)(?:\.html|\/|$)/i.exec(href);
      if (pm) {
        const pid = normalizePlateId(pm[1]);
        const abs = resolveUrl(href, BASE_PAGE_URL);
        if (pid && abs && !plateLinks.has(pid)) {
          plateLinks.set(pid, abs);
        }
      }
    }

    if (plateLinks.size > 0) {
      console.log(`[build-aerial-photos] Detectadas ${plateLinks.size} subpáginas de pranchas; baixando em lotes...`);
      const entriesList = Array.from(plateLinks.entries());
      const CONCURRENCY = 8;
      let cursor = 0;

      const worker = async () => {
        while (cursor < entriesList.length) {
          const [pid, url] = entriesList[cursor++];
          try {
            const subHtml = await fetchTextSafe(url, 25000);
            const data = extractPlateDataFromHtmlChunk(subHtml, url);
            extractedByPlate.set(pid, data);

            let sjm;
            const subJsonRe = /["']([^"']+\.json(?:\?[^"']*)?)["']/gi;
            while ((sjm = subJsonRe.exec(subHtml)) !== null) {
              const absJ = resolveUrl(sjm[1], url);
              if (absJ && absJ.startsWith('https://www.openbible.info/')) assetUrls.add(absJ);
            }
          } catch (err) {
            // Segue para as demais pranchas
          }
        }
      };

      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, entriesList.length) }, worker));
    }
  }

  // 4. Inspeciona scripts/JSONs descobertos em busca de arquivos de marcações/regiões
  const checkedAssets = Array.from(assetUrls).slice(0, 24);
  if (checkedAssets.length) {
    console.log('[build-aerial-photos] Assets descobertos:', checkedAssets.map((u) => path.basename(u)).join(', '));
  }

  for (const assetUrl of checkedAssets) {
    try {
      const txt = await fetchTextSafe(assetUrl, 25000);
      if (/\.json(?:\?|$)/i.test(assetUrl)) {
        const parsed = JSON.parse(txt);
        const count = absorbExternalJsonRegions(parsed, extractedByPlate, assetUrl);
        if (count > 0) {
          console.log(`[build-aerial-photos] Regiões absorvidas de ${path.basename(assetUrl)}: ${count} pranchas.`);
        }
      } else if (/\.js(?:\?|$)/i.test(assetUrl)) {
        let mJs;
        const jsJsonRe = /["']([^"']+\.json(?:\?[^"']*)?)["']/gi;
        while ((mJs = jsJsonRe.exec(txt)) !== null) {
          const absJ = resolveUrl(mJs[1], assetUrl);
          if (absJ && absJ.startsWith('https://www.openbible.info/') && !assetUrls.has(absJ)) {
            assetUrls.add(absJ);
            try {
              const jTxt = await fetchTextSafe(absJ, 25000);
              const parsed = JSON.parse(jTxt);
              const count = absorbExternalJsonRegions(parsed, extractedByPlate, absJ);
              if (count > 0) {
                console.log(`[build-aerial-photos] Regiões absorvidas via JS (${path.basename(absJ)}): ${count} pranchas.`);
              }
            } catch (err) {
              // Ignora
            }
          }
        }
      }
    } catch (err) {
      // Ignora asset inacessível
    }
  }

  return extractedByPlate;
}

async function buildAerialPhotosDataset() {
  const scrapedMap = await scrapeDalmanSite();

  let withRestored = 0;
  let withOriginal = 0;
  let withRegions = 0;
  let withDescription = 0;
  let totalRegions = 0;

  const plates = DALMAN_PLATES_CATALOG.map((base, idx) => {
    const pid = normalizePlateId(base.plate);
    const ext = scrapedMap.get(pid) || {};

    const restoredUrl = ext.restoredUrl || '';
    const originalUrl = ext.originalUrl || '';
    const regions = Array.isArray(ext.regions) ? ext.regions : [];
    const gridLinks = Array.isArray(ext.gridLinks) ? ext.gridLinks : [];
    const description = ext.description || '';

    if (restoredUrl) withRestored++;
    if (originalUrl) withOriginal++;
    if (regions.length) {
      withRegions++;
      totalRegions += regions.length;
    }
    if (description) withDescription++;

    return {
      idx,
      plate: base.plate,
      id: `dalman_${pid}`,
      region: base.region,
      titlePt: base.titlePt,
      titleEn: ext.titleEn || `Plate ${base.plate}`,
      places: base.places,
      lat: base.lat,
      lng: base.lng,
      routes: base.routes || [],
      refs: base.refs || [],
      pageUrl: `${BASE_PAGE_URL}#plate-${pid}`,
      restoredUrl,
      originalUrl,
      thumbUrl: ext.thumbUrl || restoredUrl || originalUrl,
      description,
      flightMeta: ext.flightMeta || {},
      viewBox: ext.viewBox || null,
      regions,
      gridLinks
    };
  });

  const payload = {
    v: 2,
    source: 'Gustaf Dalman (1925) — Edição Digital 2026 / OpenBible.info Labs',
    sourceUrl: BASE_PAGE_URL,
    totalPlates: plates.length,
    withRestored,
    withOriginal,
    withRegions,
    totalRegions,
    regionsMeta: AERIAL_REGIONS,
    plates
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  const text = JSON.stringify(payload);
  fs.writeFileSync(OUT_FILE, text, 'utf8');

  const sizeKb = (Buffer.byteLength(text, 'utf8') / 1024).toFixed(1);
  console.log(
    `[build-aerial-photos] Gerado ${OUT_FILE} (${sizeKb} KB): ${plates.length} pranchas ` +
    `(restauradas=${withRestored}, originais1925=${withOriginal}, descrições=${withDescription}, ` +
    `comMarcações=${withRegions} [${totalRegions} regiões]).`
  );

  const sampleReg = plates.find((p) => p.regions.length > 0);
  if (sampleReg) {
    console.log(
      `[build-aerial-photos] Amostra marcações Prancha ${sampleReg.plate} -> ` +
      `viewBox=${JSON.stringify(sampleReg.viewBox)} | count=${sampleReg.regions.length} | ` +
      `primeira=${JSON.stringify(sampleReg.regions[0]).slice(0, 180)}`
    );
  }
}

buildAerialPhotosDataset();

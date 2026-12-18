// Leveza (18/12/2026): dado de recurso vira modulo de Aplicacoes (.ebapp)
// no tablet, nao embutido no APK. Este script so gera dados quando chamado
// de proposito para montar o modulo: EBAPP_MODULES=1 node scripts/build-bible-places.mjs
if (process.env.EBAPP_MODULES !== '1') {
  console.log('[leveza] Geracao embutida desativada; use EBAPP_MODULES=1 para gerar o modulo .ebapp.');
  process.exit(0);
}

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  extractIdentificationDetails,
  buildWaterAndRegionGeometries,
  buildOpenBiblePhotosIndex
} from './openbible-extra-extractors.mjs';

const OPENBIBLE_REPO_URL = 'https://github.com/openbibleinfo/Bible-Geocoding-Data.git';
const THEOGRAPHIC_BASES = [
  'https://raw.githubusercontent.com/robertrouse/theographic-bible-metadata/master',
  'https://raw.githubusercontent.com/robertrouse/theographic-bible-metadata/main'
];
const OUT_FILE = path.resolve(process.cwd(), 'www/data/bible-places.json');
const OUT_WATER_FILE = path.resolve(process.cwd(), 'www/data/bible-water-bodies.json');
const OUT_PHOTOS_FILE = path.resolve(process.cwd(), 'www/data/openbible-photos.json');

// Mapa completo de siglas OSIS e USFM -> número canônico do livro (1..66)
const BOOK_NUM_MAP = {
  gen: 1, exod: 2, exo: 2, lev: 3, num: 4, deut: 5, deu: 5,
  josh: 6, jos: 6, judg: 7, jdg: 7, ruth: 8, rut: 8,
  '1sam': 9, '1sa': 9, '2sam': 10, '2sa': 10,
  '1kgs': 11, '1ki': 11, '2kgs': 12, '2ki': 12,
  '1chr': 13, '1ch': 13, '2chr': 14, '2ch': 14,
  ezra: 15, ezr: 15, neh: 16, esth: 17, est: 17,
  job: 18, ps: 19, psa: 19, prov: 20, pro: 20, eccl: 21, ecc: 21,
  song: 22, sng: 22, isa: 23, jer: 24, lam: 25, ezek: 26, ezk: 26,
  dan: 27, hos: 28, joel: 29, jol: 29, amos: 30, amo: 30,
  obad: 31, oba: 31, jonah: 32, jon: 32, mic: 33, nah: 34, nam: 34,
  hab: 35, zeph: 36, zep: 36, hag: 37, zech: 38, zec: 38, mal: 39,
  matt: 40, mat: 40, mark: 41, mrk: 41, luke: 42, luk: 42, john: 43, jhn: 43,
  acts: 44, act: 44, rom: 45, '1cor': 46, '1co': 46, '2cor': 47, '2co': 47,
  gal: 48, eph: 49, phil: 50, php: 50, col: 51,
  '1thess': 52, '1th': 52, '2thess': 53, '2th': 53,
  '1tim': 54, '1ti': 54, '2tim': 55, '2ti': 55, titus: 56, tit: 56,
  phlm: 57, phm: 57, heb: 58, jas: 59, jam: 59,
  '1pet': 60, '1pe': 60, '2pet': 61, '2pe': 61,
  '1john': 62, '1jn': 62, '2john': 63, '2jn': 63, '3john': 64, '3jn': 64,
  jude: 65, jud: 65, rev: 66
};

// Dicionário bíblico EN -> PT (ARA/ARC/NVI) para lugares frequentes, Jerusalém, tribos, Êxodo, AT e NT
const PLACE_PT_MAP = {
  'jerusalem': 'Jerusalém', 'salem': 'Salém', 'jebus': 'Jebus', 'ariel': 'Ariel',
  'city of david': 'Cidade de Davi', 'city of god': 'Cidade de Deus',
  'city of the lord': 'Cidade do Senhor', 'city of judah': 'Cidade de Judá',
  'city of palms': 'Cidade das Palmeiras', 'daughter of zion': 'Filha de Sião',
  'daughter zion': 'Filha de Sião', 'daughter of judah': 'Filha de Judá',
  'daughter judah': 'Filha de Judá', 'the lord is there': 'O Senhor Está Ali',
  'beyond the river': 'Além do Rio',

  // Marcos, portas, tanques e torres de Jerusalém
  'angle': 'Ângulo (do Muro)', 'beautiful gate': 'Porta Formosa',
  'benjamin gate': 'Porta de Benjamim', 'broad wall': 'Muro Largo',
  'corner gate': 'Porta da Esquina', 'dung gate': 'Porta do Esterco',
  'refuse gate': 'Porta do Esterco', 'east gate': 'Porta Oriental',
  'ephraim gate': 'Porta de Efraim', 'fish gate': 'Porta do Peixe',
  'fountain gate': 'Porta da Fonte', 'horse gate': 'Porta dos Cavalos',
  'middle gate': 'Porta do Meio', 'muster gate': 'Porta da Guarda',
  'inspection gate': 'Porta da Inspeção', 'new gate': 'Porta Nova',
  'north gate': 'Porta do Norte', 'old gate': 'Porta Velha',
  "people's gate": 'Porta do Povo', 'potsherd gate': 'Porta dos Cacos',
  'gate of the potsherds': 'Porta dos Cacos', 'prison gate': 'Porta da Prisão',
  'sheep gate': 'Porta das Ovelhas', 'south gate': 'Porta do Sul',
  'valley gate': 'Porta do Vale', 'water gate': 'Porta das Águas',
  'west gate': 'Porta Ocidental', 'gate of yeshanah': 'Porta Velha (Jesana)',
  'gate of the foundation': 'Porta do Fundamento', 'gate of the guard': 'Porta da Guarda',
  'east square': 'Praça Oriental', 'second quarter': 'Segundo Bairro',
  'upper pool': 'Tanque Superior', 'lower pool': 'Tanque Inferior',
  'old pool': 'Tanque Antigo', "king's pool": 'Tanque do Rei',
  "solomon's portico": 'Pórtico de Salomão',
  'house of the forest of lebanon': 'Casa do Bosque do Líbano',
  'hall of judgment': 'Salão do Julgamento', 'hall of pillars': 'Salão das Colunas',
  'hall of the throne': 'Salão do Trono', 'tower of the ovens': 'Torre dos Fornos',
  'tower of the furnaces': 'Torre dos Fornos', 'tower of the hundred': 'Torre dos Cem',
  'tower of hananel': 'Torre de Hananel', 'tower of david': 'Torre de Davi',
  'tower of siloam': 'Torre de Siloé', 'dragon spring': 'Fonte do Dragão',
  'jackal spring': 'Fonte do Chacal', 'way of holiness': 'Caminho Santo',
  'gareb': 'Garebe', 'goah': 'Goá', 'shaveh': 'Savé', 'valley of shaveh': 'Vale de Savé',
  'valley of baca': 'Vale de Baca', 'valley of rephaim': 'Vale de Refaim',
  'valley of hinnom': 'Vale de Hinom', 'valley of the son of hinnom': 'Vale do Filho de Hinom',
  'valley of jehoshaphat': 'Vale de Josafá', 'valley of decision': 'Vale da Decisão',
  'valley of elah': 'Vale de Elá', 'valley of eshcol': 'Vale de Escol',
  'valley of achor': 'Vale de Acor', 'valley of siddim': 'Vale de Sidim',
  'valley of salt': 'Vale do Sal', 'valley of beracah': 'Vale de Beraca',
  'valley of slaughter': 'Vale da Matança', 'valley of vision': 'Vale da Visão',
  "king's valley": 'Vale do Rei', 'millo': 'Milo', 'ophel': 'Ofel',
  'mortar': 'Mactés', 'parbar': 'Parbar', 'silla': 'Sila', 'shallecheth': 'Salequete',
  'perez-uzzah': 'Perez-Uzá', 'uzza': 'Uzá', 'garden of uzza': 'Jardim de Uzá',
  'akeldama': 'Aqueldama', 'field of blood': 'Campo de Sangue',
  "potter's field": 'Campo do Oleiro', "fuller's field": 'Campo do Lavandeiro',
  'baal-hamon': 'Baal-Hamom',

  // Tribos e reinos
  'benjamin': 'Benjamim', 'reuben': 'Rúben', 'simeon': 'Simeão', 'levi': 'Levi',
  'issachar': 'Issacar', 'zebulun': 'Zebulom', 'joseph': 'José', 'ephraim': 'Efraim',
  'manasseh': 'Manassés', 'naphtali': 'Naftali', 'gad': 'Gade', 'asher': 'Aser',
  'kingdom of judah': 'Reino de Judá', 'kingdom of israel': 'Reino de Israel',

  // Cidades e lugares do NT e AT
  'bethlehem': 'Belém', 'ephrath': 'Efrata', 'ephrathah': 'Efrata',
  'nazareth': 'Nazaré', 'capernaum': 'Cafarnaum', 'bethsaida': 'Betsaida',
  'cana': 'Caná', 'chorazin': 'Corazim', 'magdala': 'Magdala', 'dalmanutha': 'Dalmanuta',
  'nain': 'Naim', 'tiberias': 'Tiberíades', 'gadara': 'Gadara', 'gerasa': 'Gerasa',
  'bethany': 'Betânia', 'bethphage': 'Betfagé', 'emmaus': 'Emaús',
  'gethsemane': 'Getsêmani', 'golgotha': 'Gólgota', 'calvary': 'Calvário',
  'siloam': 'Siloé', 'bethesda': 'Betesda', 'gabbatha': 'Gábata',
  'jericho': 'Jericó', 'hebron': 'Hebrom', 'mamre': 'Manre', 'kiriath-arba': 'Quiriate-Arba',
  'bethel': 'Betel', 'luz': 'Luz', 'shechem': 'Siquém', 'sychar': 'Sicar',
  'beersheba': 'Berseba', 'beer-sheba': 'Berseba', 'shiloh': 'Siló',
  'gilgal': 'Gilgal', 'gibeon': 'Gibeom', 'gibeah': 'Gibeá', 'ramah': 'Ramá',
  'arimathea': 'Arimateia', 'mizpah': 'Mispá', 'mizpeh': 'Mispá',
  'megiddo': 'Megido', 'armageddon': 'Armagedom', 'jezreel': 'Jezreel',
  'dan': 'Dã', 'laish': 'Laís', 'hazor': 'Hazor', 'lachish': 'Laquis',
  'en-gedi': 'En-Gedi', 'engedi': 'En-Gedi', 'gaza': 'Gaza',
  'ashdod': 'Asdode', 'azotus': 'Azoto', 'ashkelon': 'Ascalom', 'ekron': 'Ecrom', 'gath': 'Gate',
  'joppa': 'Jope', 'lydda': 'Lida', 'sharon': 'Sarom',
  'caesarea': 'Cesareia', 'caesarea philippi': 'Cesareia de Filipe',
  'tyre': 'Tiro', 'sidon': 'Sidom', 'zidon': 'Sidom', 'damascus': 'Damasco',
  'samaria': 'Samaria', 'sodom': 'Sodoma', 'gomorrah': 'Gomorra',
  'zoar': 'Zoar', 'admah': 'Admá', 'zeboiim': 'Zeboim',

  'egypt': 'Egito', 'goshen': 'Gósen', 'rameses': 'Ramessés', 'raamses': 'Ramessés',
  'pithom': 'Pitom', 'succoth': 'Sucote', 'etham': 'Etã', 'pi-hahiroth': 'Pi-Hairote',
  'migdol': 'Migdol', 'baal-zephon': 'Baal-Zefom', 'marah': 'Mara', 'elim': 'Elim',
  'shur': 'Sur', 'sin': 'Sim', 'dophkah': 'Dofca', 'alush': 'Alus',
  'rephidim': 'Refidim', 'massah': 'Massá', 'meribah': 'Meribá',
  'sinai': 'Sinai', 'horeb': 'Horebe', 'taberah': 'Taberá',
  'kibroth-hattaavah': 'Quibrote-Hataavá', 'hazeroth': 'Hazerote',
  'paran': 'Parã', 'kadesh': 'Cades', 'kadesh-barnea': 'Cades-Barneia',
  'zin': 'Zim', 'hormah': 'Horma', 'ezion-geber': 'Eziom-Geber', 'elath': 'Elate',
  'eloth': 'Elote', 'punon': 'Punom', 'oboth': 'Obote', 'shittim': 'Sitim',
  'abel-shittim': 'Abel-Sitim', 'pisgah': 'Pisga', 'nebo': 'Monte Nebo', 'peor': 'Peor',
  'heshbon': 'Hesbom', 'dibon': 'Dibom', 'aroer': 'Aroer', 'medeba': 'Medeba',
  'jahaz': 'Jaza', 'jazer': 'Jazer', 'edrei': 'Edrei', 'ashtaroth': 'Astarote',
  'zoan': 'Zoã', 'memphis': 'Mênfis', 'noph': 'Nofe', 'on': 'Om',
  'tahpanhes': 'Tafnes', 'no': 'Nô', 'thebes': 'Tebas', 'syene': 'Siene', 'pathros': 'Patros',

  'ai': 'Ai', 'achor': 'Acor', 'beth-horon': 'Bete-Horom', 'aijalon': 'Aijalom',
  'makkedah': 'Maquedá', 'libnah': 'Libna', 'eglon': 'Eglom', 'debir': 'Debir',
  'merom': 'Merom', 'ebal': 'Ebal', 'gerizim': 'Gerizim', 'timnath-serah': 'Timnate-Sera',
  'bochim': 'Boquim', 'ophrah': 'Ofra', 'harod': 'Harode', 'penuel': 'Penuel', 'peniel': 'Peniel',
  'mahanaim': 'Maanaim', 'thebez': 'Tebes', 'zorah': 'Zorá', 'eshtaol': 'Estaol',
  'timnah': 'Timna', 'sorek': 'Soreque', 'etam': 'Etão', 'lehi': 'Leí',
  'jabesh-gilead': 'Jabes-Gileade', 'jabesh': 'Jabes', 'ebenezer': 'Ebenézer',
  'aphek': 'Afeque', 'beth-shemesh': 'Bete-Semes', 'kiriath-jearim': 'Quiriate-Jearim',
  'kirjath-jearim': 'Quiriate-Jearim', 'michmash': 'Micmás', 'michmas': 'Micmás',
  'nob': 'Nobe', 'adullam': 'Adulão', 'keilah': 'Queila', 'ziph': 'Zife',
  'maon': 'Maom', 'carmel': 'Carmelo', 'ziklag': 'Ziclague', 'shunem': 'Suném',
  'en-dor': 'En-Dor', 'endor': 'En-Dor', 'gilboa': 'Gilboa', 'beth-shan': 'Bete-Seã',
  'beth-shean': 'Bete-Seã', 'rabbah': 'Rabá', 'tekoa': 'Tecoa', 'bahurim': 'Baurim',
  'rogelim': 'Rogelim', 'gihon': 'Giom', 'en-rogel': 'En-Rogel', 'gezer': 'Gezer',
  'tirzah': 'Tirza', 'cherith': 'Querite', 'zarephath': 'Sarepta', 'dothan': 'Dotã',
  'ramoth-gilead': 'Ramote-Gileade', 'abel-meholah': 'Abel-Meolá', 'anathoth': 'Anatote',
  'moresheth-gath': 'Moresete-Gate', 'azekah': 'Azeca', 'socoh': 'Socó', 'soco': 'Socó',
  'elah': 'Elá', 'kidron': 'Cedrom', 'hinnom': 'Hinom', 'topheth': 'Tofete',
  'negev': 'Neguebe', 'negeb': 'Neguebe', 'arabah': 'Arabá', 'shephelah': 'Sefelá',
  'philistia': 'Filístia', 'canaan': 'Canaã', 'israel': 'Israel', 'judah': 'Judá',
  'judea': 'Judeia', 'judaea': 'Judeia', 'galilee': 'Galileia', 'perea': 'Pereia',
  'decapolis': 'Decápolis', 'idumea': 'Idumeia', 'midian': 'Midiã', 'edom': 'Edom',
  'seir': 'Seir', 'bozrah': 'Bozra', 'temans': 'Temã', 'teman': 'Temã',
  'moab': 'Moabe', 'ammon': 'Amom', 'gilead': 'Gileade', 'bashan': 'Basã',
  'golan': 'Golã', 'hermon': 'Hermom', 'tabor': 'Tabor', 'lebanon': 'Líbano',
  'phoenicia': 'Fenícia', 'syria': 'Síria', 'aram': 'Arã', 'hamath': 'Hamate',
  'riblah': 'Ribla', 'tadmor': 'Tadmor', 'gebal': 'Gebal', 'arvad': 'Arvade',

  'eden': 'Éden', 'nod': 'Node', 'ararat': 'Ararate', 'armenia': 'Armênia',
  'shinar': 'Sinar', 'babel': 'Babel', 'babylon': 'Babilônia', 'babylonia': 'Babilônia',
  'chaldea': 'Caldeia', 'ur': 'Ur', 'haran': 'Harã', 'paddan-aram': 'Padã-Arã',
  'mesopotamia': 'Mesopotâmia', 'carchemish': 'Carquemis', 'nineveh': 'Nínive',
  'assyria': 'Assíria', 'calah': 'Calá', 'asshur': 'Assur', 'gozan': 'Gozã', 'habor': 'Habor',
  'persia': 'Pérsia', 'media': 'Média', 'elam': 'Elão', 'susa': 'Susã', 'shushan': 'Susã',
  'ecbatana': 'Ecbatana', 'achmetha': 'Acmeta', 'chebar': 'Quebar',
  'arabia': 'Arábia', 'sheba': 'Sabá', 'dedan': 'Dedã', 'kedar': 'Quedar',
  'ophir': 'Ofir', 'cush': 'Cuxe', 'ethiopia': 'Etiópia', 'libya': 'Líbia',
  'cyrene': 'Cirene', 'alexandria': 'Alexandria', 'tarshish': 'Társis', 'kittim': 'Quitim',
  'palestine': 'Palestina', 'west bank': 'Cisjordânia', 'gaza strip': 'Faixa de Gaza',
  'turkey': 'Turquia', 'anatolia': 'Anatólia', 'iraq': 'Iraque', 'iran': 'Irã',
  'saudi arabia': 'Arábia Saudita', 'yemen': 'Iêmen', 'sudan': 'Sudão',

  'antioch': 'Antioquia', 'pisidian antioch': 'Antioquia da Pisídia',
  'tarsus': 'Tarso', 'cyprus': 'Chipre', 'salamis': 'Salamina', 'paphos': 'Pafos',
  'perga': 'Perge', 'pamphylia': 'Panfília', 'attalia': 'Atália', 'pisidia': 'Pisídia',
  'iconium': 'Icônio', 'lystra': 'Listra', 'derbe': 'Derbe', 'lycaonia': 'Licaônia',
  'galatia': 'Galácia', 'phrygia': 'Frígia', 'mysia': 'Mísia', 'troas': 'Trôade',
  'assos': 'Assos', 'mitylene': 'Mitilene', 'chios': 'Quios', 'samos': 'Samos',
  'cos': 'Cós', 'rhodes': 'Rodes', 'patara': 'Pátara', 'myra': 'Mirra',
  'cnidus': 'Cnido', 'lycia': 'Lícia', 'cilicia': 'Cilícia', 'cappadocia': 'Capadócia',
  'pontus': 'Ponto', 'bithynia': 'Bitínia', 'asia': 'Ásia',
  'ephesus': 'Éfeso', 'smyrna': 'Esmirna', 'pergamum': 'Pérgamo', 'pergamos': 'Pérgamo',
  'thyatira': 'Tiatira', 'sardis': 'Sardes', 'philadelphia': 'Filadélfia',
  'laodicea': 'Laodiceia', 'colossae': 'Colossos', 'hierapolis': 'Hierápolis',
  'miletus': 'Mileto', 'patmos': 'Patmos', 'samothrace': 'Samotrácia',
  'neapolis': 'Neápolis', 'philippi': 'Filipos', 'amphipolis': 'Anfípolis',
  'apollonia': 'Apolônia', 'thessalonica': 'Tessalônica', 'berea': 'Bereia', 'beroea': 'Bereia',
  'macedonia': 'Macedônia', 'greece': 'Grécia', 'achaia': 'Acaia',
  'athens': 'Atenas', 'corinth': 'Corinto', 'cenchreae': 'Cencreia',
  'illyricum': 'Ilírico', 'dalmatia': 'Dalmácia', 'nicopolis': 'Nicópolis',
  'crete': 'Creta', 'fair havens': 'Bons Portos', 'lasea': 'Laseia',
  'phoenix': 'Fenice', 'cauda': 'Cauda', 'clauda': 'Cauda', 'salmone': 'Salmone',
  'malta': 'Malta', 'melita': 'Malta', 'syracuse': 'Siracusa', 'rhegium': 'Régio',
  'puteoli': 'Putéoli', 'forum of appius': 'Praça de Ápio', 'three taverns': 'Três Vendas',
  'rome': 'Roma', 'italy': 'Itália', 'sicily': 'Sicília', 'spain': 'Espanha', 'ptolemais': 'Ptolemaida',

  'jordan': 'Rio Jordão', 'jordan river': 'Rio Jordão', 'river jordan': 'Rio Jordão',
  'euphrates': 'Rio Eufrates', 'tigris': 'Rio Tigre', 'hiddekel': 'Hidequel',
  'nile': 'Rio Nilo', 'arnon': 'Rio Arnom', 'jabbok': 'Rio Jaboque', 'kishon': 'Rio Quisom',
  'red sea': 'Mar Vermelho', 'dead sea': 'Mar Morto', 'salt sea': 'Mar Salgado',
  'sea of galilee': 'Mar da Galileia', 'gennesaret': 'Genesaré', 'chinnereth': 'Quinerete',
  'mediterranean sea': 'Mar Mediterrâneo', 'great sea': 'Mar Grande',
  'mount of olives': 'Monte das Oliveiras', 'olivet': 'Monte das Oliveiras',
  'mount sinai': 'Monte Sinai', 'mount horeb': 'Monte Horebe',
  'mount carmel': 'Monte Carmelo', 'mount hermon': 'Monte Hermom',
  'mount tabor': 'Monte Tabor', 'mount nebo': 'Monte Nebo', 'mount hor': 'Monte Hor',
  'mount zion': 'Monte Sião', 'zion': 'Sião', 'moriah': 'Moriá', 'mount moriah': 'Monte Moriá',
  'david': 'Davi', 'solomon': 'Salomão', 'moses': 'Moisés', 'jacob': 'Jacó',
  'abraham': 'Abraão', 'isaac': 'Isaque', 'joshua': 'Josué', 'elijah': 'Elias',
  'elisha': 'Eliseu', 'samuel': 'Samuel', 'saul': 'Saul', 'jonathan': 'Jônatas',
  'hezekiah': 'Ezequias', 'josiah': 'Josias', 'nehemiah': 'Neemias', 'ezra': 'Esdras',
  'isaiah': 'Isaías', 'jeremiah': 'Jeremias', 'ezekiel': 'Ezequiel', 'daniel': 'Daniel',
  'paul': 'Paulo', 'peter': 'Pedro', 'john': 'João', 'jesus': 'Jesus', 'herod': 'Herodes'
};

// Qualificadores comuns entre parênteses (ex.: Benjamin (Territory) -> Benjamim (Território))
const PAREN_QUALIFIER_PT = {
  'territory': 'Território',
  'tribe': 'Tribo',
  'region': 'Região',
  'kingdom': 'Reino',
  'province': 'Província',
  'district': 'Distrito',
  'city': 'Cidade',
  'town': 'Cidade',
  'village': 'Aldeia',
  'settlement': 'Localidade',
  'river': 'Rio',
  'brook': 'Ribeiro',
  'stream': 'Riacho',
  'wadi': 'Wadi',
  'mount': 'Monte',
  'mountain': 'Monte',
  'hill': 'Colina',
  'valley': 'Vale',
  'plain': 'Planície',
  'desert': 'Deserto',
  'wilderness': 'Deserto',
  'sea': 'Mar',
  'lake': 'Lago',
  'pool': 'Tanque',
  'spring': 'Fonte',
  'well': 'Poço',
  'gate': 'Porta',
  'wall': 'Muro',
  'tower': 'Torre',
  'island': 'Ilha',
  'garden': 'Jardim',
  'forest': 'Bosque',
  'field': 'Campo',
  'people': 'Povo',
  'land': 'Terra',
  'north': 'Norte',
  'south': 'Sul',
  'east': 'Leste',
  'west': 'Oeste',
  'upper': 'Superior',
  'lower': 'Inferior',
  'ancient': 'Antigo',
  'modern': 'Moderno'
};

// Adjetivos ingleses usados antes de substantivos (concordância masculino / feminino)
const ADJECTIVE_PT = {
  'east': { m: 'Oriental', f: 'Oriental' },
  'eastern': { m: 'Oriental', f: 'Oriental' },
  'west': { m: 'Ocidental', f: 'Ocidental' },
  'western': { m: 'Ocidental', f: 'Ocidental' },
  'north': { m: 'do Norte', f: 'do Norte' },
  'northern': { m: 'do Norte', f: 'do Norte' },
  'south': { m: 'do Sul', f: 'do Sul' },
  'southern': { m: 'do Sul', f: 'do Sul' },
  'new': { m: 'Novo', f: 'Nova' },
  'old': { m: 'Antigo', f: 'Velha' },
  'ancient': { m: 'Antigo', f: 'Antiga' },
  'upper': { m: 'Superior', f: 'Superior' },
  'lower': { m: 'Inferior', f: 'Inferior' },
  'middle': { m: 'do Meio', f: 'do Meio' },
  'inner': { m: 'Interno', f: 'Interna' },
  'outer': { m: 'Externo', f: 'Externa' },
  'great': { m: 'Grande', f: 'Grande' },
  'big': { m: 'Grande', f: 'Grande' },
  'little': { m: 'Pequeno', f: 'Pequena' },
  'small': { m: 'Pequeno', f: 'Pequena' },
  'broad': { m: 'Largo', f: 'Larga' },
  'wide': { m: 'Largo', f: 'Larga' },
  'long': { m: 'Longo', f: 'Longa' },
  'high': { m: 'Alto', f: 'Alta' },
  'deep': { m: 'Profundo', f: 'Profunda' },
  'beautiful': { m: 'Formoso', f: 'Formosa' },
  'fair': { m: 'Bom', f: 'Boa' },
  'good': { m: 'Bom', f: 'Boa' },
  'holy': { m: 'Santo', f: 'Santa' },
  'sacred': { m: 'Sagrado', f: 'Sagrada' },
  'royal': { m: 'Real', f: 'Real' },
  'golden': { m: 'Dourado', f: 'Dourada' },
  'first': { m: 'Primeiro', f: 'Primeira' },
  'second': { m: 'Segundo', f: 'Segunda' },
  'third': { m: 'Terceiro', f: 'Terceira' },
  'red': { m: 'Vermelho', f: 'Vermelha' },
  'dead': { m: 'Morto', f: 'Morta' },
  'salt': { m: 'Salgado', f: 'Salgada' },
  'white': { m: 'Branco', f: 'Branca' },
  'black': { m: 'Negro', f: 'Negra' },
  'dry': { m: 'Seco', f: 'Seca' }
};

// Substantivos ingleses usados como modificadores (ex.: Fish Gate -> Porta do Peixe)
const NOUN_MODIFIER_PT = {
  'fish': 'do Peixe',
  'sheep': 'das Ovelhas',
  'horse': 'dos Cavalos',
  'water': 'das Águas',
  'valley': 'do Vale',
  'corner': 'da Esquina',
  'dung': 'do Esterco',
  'refuse': 'do Esterco',
  'fountain': 'da Fonte',
  'prison': 'da Prisão',
  'guard': 'da Guarda',
  'muster': 'da Guarda',
  'inspection': 'da Inspeção',
  'potsherd': 'dos Cacos',
  'potsherds': 'dos Cacos',
  'foundation': 'do Fundamento',
  'dragon': 'do Dragão',
  'jackal': 'do Chacal',
  'ovens': 'dos Fornos',
  'furnaces': 'dos Fornos',
  'pillars': 'das Colunas',
  'judgment': 'do Julgamento',
  'throne': 'do Trono',
  'king': 'do Rei',
  'queen': 'da Rainha',
  'lord': 'do Senhor',
  'god': 'de Deus',
  'people': 'do Povo',
  'potter': 'do Oleiro',
  'fuller': 'do Lavandeiro',
  'blood': 'de Sangue',
  'holiness': 'da Santidade',
  'slaughter': 'da Matança',
  'vision': 'da Visão',
  'decision': 'da Decisão',
  'salt': 'do Sal',
  'palms': 'das Palmeiras',
  'olives': 'das Oliveiras',
  'cedars': 'dos Cedros',
  'shepherds': 'dos Pastores'
};

// Palavras comuns em inglês protegidas contra transliteração fonética cega
const COMMON_ENGLISH_WORD_PT = {
  'kingdom': 'Reino',
  'empire': 'Império',
  'territory': 'Território',
  'region': 'Região',
  'province': 'Província',
  'district': 'Distrito',
  'tribe': 'Tribo',
  'city': 'Cidade',
  'town': 'Cidade',
  'village': 'Aldeia',
  'gate': 'Porta',
  'wall': 'Muro',
  'pool': 'Tanque',
  'tower': 'Torre',
  'square': 'Praça',
  'quarter': 'Bairro',
  'portico': 'Pórtico',
  'court': 'Átrio',
  'hall': 'Salão',
  'house': 'Casa',
  'temple': 'Templo',
  'altar': 'Altar',
  'pillar': 'Coluna',
  'pillars': 'Colunas',
  'tomb': 'Túmulo',
  'cave': 'Caverna',
  'rock': 'Rocha',
  'cliff': 'Penhasco',
  'hill': 'Colina',
  'hills': 'Colinas',
  'mount': 'Monte',
  'mountain': 'Monte',
  'mountains': 'Montes',
  'valley': 'Vale',
  'plain': 'Planície',
  'plains': 'Campinas',
  'desert': 'Deserto',
  'wilderness': 'Deserto',
  'river': 'Rio',
  'brook': 'Ribeiro',
  'stream': 'Riacho',
  'sea': 'Mar',
  'lake': 'Lago',
  'waters': 'Águas',
  'spring': 'Fonte',
  'fountain': 'Fonte',
  'well': 'Poço',
  'field': 'Campo',
  'forest': 'Bosque',
  'garden': 'Jardim',
  'road': 'Estrada',
  'way': 'Caminho',
  'path': 'Caminho',
  'pass': 'Passagem',
  'ascent': 'Subida',
  'ford': 'Vau',
  'fords': 'Vaus',
  'island': 'Ilha',
  'peninsula': 'Península',
  'cape': 'Cabo',
  'gulf': 'Golfo',
  'bay': 'Baía',
  'harbor': 'Porto',
  'port': 'Porto',
  'coast': 'Costa',
  'border': 'Fronteira',
  'land': 'Terra',
  'fortress': 'Fortaleza',
  'citadel': 'Cidadela',
  'camp': 'Acampamento',
  'bridge': 'Ponte',
  'street': 'Rua',
  'market': 'Mercado',
  'stone': 'Pedra',
  'oak': 'Carvalho',
  'tree': 'Árvore',
  'heights': 'Alturas',
  'slopes': 'Encostas',
  'ridge': 'Cordilheira',
  'range': 'Cordilheira',
  'plateau': 'Planalto',
  'oasis': 'Oásis',
  'angle': 'Ângulo',
  'broad': 'Largo',
  'beautiful': 'Formosa',
  'fish': 'Peixe',
  'sheep': 'Ovelhas',
  'horse': 'Cavalo',
  'water': 'Água',
  'corner': 'Esquina',
  'dung': 'Esterco',
  'prison': 'Prisão',
  'guard': 'Guarda',
  'foundation': 'Fundamento',
  'lord': 'Senhor',
  'god': 'Deus',
  'king': 'Rei',
  'queen': 'Rainha',
  'daughter': 'Filha',
  'son': 'Filho',
  'people': 'Povo',
  'north': 'Norte',
  'south': 'Sul',
  'east': 'Leste',
  'west': 'Oeste',
  'upper': 'Superior',
  'lower': 'Inferior',
  'middle': 'Meio',
  'new': 'Novo',
  'old': 'Antigo',
  'great': 'Grande',
  'little': 'Pequeno',
  'holy': 'Santo',
  'royal': 'Real',
  'second': 'Segundo',
  'first': 'Primeiro',
  'third': 'Terceiro',
  'three': 'Três',
  'seven': 'Sete'
};

// Sufixos ingleses para inversão estrutural (ex.: X Gate -> Porta de X)
const SUFFIX_RULES = [
  { re: /^(.+?)\s+gate$/i, pt: 'Porta', gender: 'f' },
  { re: /^(.+?)\s+wall$/i, pt: 'Muro', gender: 'm' },
  { re: /^(.+?)\s+pool$/i, pt: 'Tanque', gender: 'm' },
  { re: /^(.+?)\s+tower$/i, pt: 'Torre', gender: 'f' },
  { re: /^(.+?)\s+square$/i, pt: 'Praça', gender: 'f' },
  { re: /^(.+?)\s+quarter$/i, pt: 'Bairro', gender: 'm' },
  { re: /^(.+?)\s+portico$/i, pt: 'Pórtico', gender: 'm' },
  { re: /^(.+?)\s+hill$/i, pt: 'Colina', gender: 'f' },
  { re: /^(.+?)\s+(?:mountain|mount)$/i, pt: 'Monte', gender: 'm' },
  { re: /^(.+?)\s+valley$/i, pt: 'Vale', gender: 'm' },
  { re: /^(.+?)\s+plain$/i, pt: 'Planície', gender: 'f' },
  { re: /^(.+?)\s+plains$/i, pt: 'Campinas', gender: 'f' },
  { re: /^(.+?)\s+(?:desert|wilderness)$/i, pt: 'Deserto', gender: 'm' },
  { re: /^(.+?)\s+river$/i, pt: 'Rio', gender: 'm', directName: true },
  { re: /^(.+?)\s+brook$/i, pt: 'Ribeiro', gender: 'm' },
  { re: /^(.+?)\s+stream$/i, pt: 'Riacho', gender: 'm' },
  { re: /^(.+?)\s+sea$/i, pt: 'Mar', gender: 'm' },
  { re: /^(.+?)\s+lake$/i, pt: 'Lago', gender: 'm' },
  { re: /^(.+?)\s+(?:spring|fountain)$/i, pt: 'Fonte', gender: 'f' },
  { re: /^(.+?)\s+well$/i, pt: 'Poço', gender: 'm' },
  { re: /^(.+?)\s+cave$/i, pt: 'Caverna', gender: 'f' },
  { re: /^(.+?)\s+rock$/i, pt: 'Rocha', gender: 'f' },
  { re: /^(.+?)\s+field$/i, pt: 'Campo', gender: 'm' },
  { re: /^(.+?)\s+forest$/i, pt: 'Bosque', gender: 'm' },
  { re: /^(.+?)\s+garden$/i, pt: 'Jardim', gender: 'm' },
  { re: /^(.+?)\s+road$/i, pt: 'Estrada', gender: 'f' },
  { re: /^(.+?)\s+way$/i, pt: 'Caminho', gender: 'm' },
  { re: /^(.+?)\s+pass$/i, pt: 'Passagem', gender: 'f' },
  { re: /^(.+?)\s+ford$/i, pt: 'Vau', gender: 'm' },
  { re: /^(.+?)\s+island$/i, pt: 'Ilha', gender: 'f' },
  { re: /^(.+?)\s+peninsula$/i, pt: 'Península', gender: 'f' },
  { re: /^(.+?)\s+gulf$/i, pt: 'Golfo', gender: 'm' },
  { re: /^(.+?)\s+bay$/i, pt: 'Baía', gender: 'f' },
  { re: /^(.+?)\s+territory$/i, pt: 'Território', gender: 'm' },
  { re: /^(.+?)\s+kingdom$/i, pt: 'Reino', gender: 'm' },
  { re: /^(.+?)\s+province$/i, pt: 'Província', gender: 'f' },
  { re: /^(.+?)\s+region$/i, pt: 'Região', gender: 'f' },
  { re: /^(.+?)\s+district$/i, pt: 'Distrito', gender: 'm' },
  { re: /^(.+?)\s+fortress$/i, pt: 'Fortaleza', gender: 'f' },
  { re: /^(.+?)\s+citadel$/i, pt: 'Cidadela', gender: 'f' },
  { re: /^(.+?)\s+altar$/i, pt: 'Altar', gender: 'm' },
  { re: /^(.+?)\s+temple$/i, pt: 'Templo', gender: 'm' },
  { re: /^(.+?)\s+house$/i, pt: 'Casa', gender: 'f' },
  { re: /^(.+?)\s+hall$/i, pt: 'Salão', gender: 'm' },
  { re: /^(.+?)\s+tomb$/i, pt: 'Túmulo', gender: 'm' },
  { re: /^(.+?)\s+camp$/i, pt: 'Acampamento', gender: 'm' },
  { re: /^(.+?)\s+bridge$/i, pt: 'Ponte', gender: 'f' },
  { re: /^(.+?)\s+street$/i, pt: 'Rua', gender: 'f' },
  { re: /^(.+?)\s+stone$/i, pt: 'Pedra', gender: 'f' },
  { re: /^(.+?)\s+oak$/i, pt: 'Carvalho', gender: 'm' },
  { re: /^(.+?)\s+heights$/i, pt: 'Alturas', gender: 'f' },
  { re: /^(.+?)\s+(?:ridge|range)$/i, pt: 'Cordilheira', gender: 'f' },
  { re: /^(.+?)\s+plateau$/i, pt: 'Planalto', gender: 'm' },
  { re: /^(.+?)\s+oasis$/i, pt: 'Oásis', gender: 'm' }
];

// Mapeamento canônico de feição geográfica -> { code, labelPt }
const FEATURE_TYPE_DEFS = [
  { code: 'city', labelPt: 'Cidade / Localidade', match: ['city', 'town', 'village', 'settlement', 'settlement in modern city', 'inhabited place', 'harbor', 'port', 'camp', 'campsite'] },
  { code: 'region', labelPt: 'Região / Território', match: ['region', 'territory', 'country', 'kingdom', 'province', 'district', 'people', 'people group', 'tribe', 'land', 'area', 'natural area', 'natural region'] },
  { code: 'mountain', labelPt: 'Monte / Colina', match: ['mountain', 'mountain range', 'mountain ridge', 'mountain pass', 'hill', 'ridge', 'peak', 'cliff', 'rock', 'high place', 'slope', 'pass', 'promontory'] },
  { code: 'river', labelPt: 'Rio / Ribeiro', match: ['river', 'stream', 'wadi', 'brook', 'canal', 'channel', 'ford'] },
  { code: 'sea', labelPt: 'Mar / Lago', match: ['sea', 'lake', 'bay', 'gulf', 'ocean', 'body of water'] },
  { code: 'island', labelPt: 'Ilha', match: ['island', 'peninsula', 'cape'] },
  { code: 'valley', labelPt: 'Vale', match: ['valley', 'ravine', 'gorge', 'canyon'] },
  { code: 'desert', labelPt: 'Deserto', match: ['desert', 'wilderness', 'steppe'] },
  { code: 'water', labelPt: 'Fonte / Poço / Tanque', match: ['spring', 'settlement and spring', 'well', 'pool', 'water', 'cistern', 'fountain', 'oasis'] },
  { code: 'plain', labelPt: 'Planície / Campo', match: ['plain', 'field', 'garden', 'forest', 'meadow', 'grove', 'orchard', 'vineyard', 'tree'] },
  { code: 'structure', labelPt: 'Estrutura / Monumento', match: ['structure', 'building', 'fortress', 'fortification', 'gate', 'altar', 'temple', 'wall', 'tower', 'tomb', 'cave', 'house', 'palace', 'hall', 'room', 'stone heap', 'mine', 'district in settlement', 'threshing floor', 'landmark'] },
  { code: 'road', labelPt: 'Caminho / Estrada', match: ['road', 'way', 'route', 'path', 'ascent'] }
];

const CURATED_PART_OF_FALLBACK = {
  'nazareth': 'Galilee',
  'capernaum': 'Galilee',
  'bethsaida': 'Galilee',
  'cana': 'Galilee',
  'chorazin': 'Galilee',
  'magdala': 'Galilee',
  'nain': 'Galilee',
  'tiberias': 'Galilee',
  'sea of galilee': 'Galilee',
  'mount tabor': 'Galilee',
  'galilee': 'Israel',
  'judea': 'Israel',
  'samaria': 'Israel',
  'jerusalem': 'Judea',
  'bethlehem': 'Judea',
  'bethany': 'Judea',
  'emmaus': 'Judea',
  'hebron': 'Judea',
  'jericho': 'Judea',
  'en-gedi': 'Judea',
  'lachish': 'Judea',
  'beersheba': 'Judea',
  'gethsemane': 'Jerusalem',
  'golgotha': 'Jerusalem',
  'siloam': 'Jerusalem',
  'mount of olives': 'Jerusalem',
  'mount zion': 'Jerusalem',
  'shechem': 'Samaria',
  'sychar': 'Samaria',
  'bethel': 'Israel',
  'shiloh': 'Israel',
  'megiddo': 'Israel',
  'jezreel': 'Israel',
  'gaza': 'Philistia',
  'ashdod': 'Philistia',
  'ashkelon': 'Philistia',
  'ekron': 'Philistia',
  'gath': 'Philistia',
  'tyre': 'Phoenicia',
  'sidon': 'Phoenicia',
  'damascus': 'Syria',
  'antioch': 'Syria',
  'tarsus': 'Cilicia',
  'ephesus': 'Asia',
  'smyrna': 'Asia',
  'pergamum': 'Asia',
  'thyatira': 'Asia',
  'sardis': 'Asia',
  'philadelphia': 'Asia',
  'laodicea': 'Asia',
  'miletus': 'Asia',
  'colossae': 'Phrygia',
  'iconium': 'Galatia',
  'lystra': 'Lycaonia',
  'derbe': 'Lycaonia',
  'perga': 'Pamphylia',
  'philippi': 'Macedonia',
  'thessalonica': 'Macedonia',
  'berea': 'Macedonia',
  'neapolis': 'Macedonia',
  'athens': 'Achaia',
  'corinth': 'Achaia',
  'cenchreae': 'Achaia',
  'achaia': 'Greece',
  'macedonia': 'Greece',
  'rome': 'Italy',
  'puteoli': 'Italy',
  'rhegium': 'Italy',
  'syracuse': 'Italy',
  'salamis': 'Cyprus',
  'paphos': 'Cyprus',
  'fair havens': 'Crete',
  'goshen': 'Egypt',
  'memphis': 'Egypt',
  'alexandria': 'Egypt',
  'babylon': 'Babylonia',
  'nineveh': 'Assyria',
  'susa': 'Persia'
};

function normalizeKey(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function isInternalRecordId(str) {
  const clean = String(str || '').trim();
  if (!clean) return true;
  if (/^rec[a-z0-9]{11,}$/i.test(clean)) return true;
  if (/^[a-z0-9]{15,}$/i.test(clean) && /\d/.test(clean) && /[a-z]/i.test(clean)) return true;
  return false;
}

function cleanFriendlyName(raw) {
  return String(raw || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+\d+$/, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function asStringArray(val) {
  if (val === null || val === undefined) return [];
  if (Array.isArray(val)) {
    return val
      .map((x) => {
        if (typeof x === 'string') return x.trim();
        if (typeof x === 'number' && Number.isFinite(x)) return String(x);
        if (x && typeof x === 'object') {
          return String(x.toponym || x.name || x.id || x.identifier || '').trim();
        }
        return '';
      })
      .filter((s) => s && !isInternalRecordId(s));
  }
  if (typeof val === 'string') {
    const clean = val.trim();
    return clean && !isInternalRecordId(clean) ? [clean] : [];
  }
  return [];
}

function unwrapRecord(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.fields && typeof raw.fields === 'object') {
    return {
      _recordId: String(raw.id || '').trim(),
      ...raw.fields,
      id: raw.fields.id || raw.id || ''
    };
  }
  return {
    _recordId: String(raw.id || '').trim(),
    ...raw
  };
}

function transliterateWordToPt(word) {
  const clean = String(word || '').trim();
  if (!clean) return '';
  const low = clean.toLowerCase();
  if (PLACE_PT_MAP[low]) return PLACE_PT_MAP[low];
  if (COMMON_ENGLISH_WORD_PT[low]) return COMMON_ENGLISH_WORD_PT[low];

  if (clean.includes('-')) {
    const parts = clean.split('-');
    return parts.map((p, idx) => {
      const pl = p.toLowerCase();
      if (idx === 0 && pl === 'beth') return 'Bete';
      if (idx === 0 && (pl === 'kiriath' || pl === 'kirjath')) return 'Quiriate';
      if (idx === 0 && pl === 'beer') return 'Beer';
      if (idx === 0 && pl === 'en') return 'En';
      if (idx === 0 && pl === 'baal') return 'Baal';
      if (idx === 0 && pl === 'abel') return 'Abel';
      if (idx === 0 && pl === 'ramoth') return 'Ramote';
      if (idx === 0 && pl === 'hazezon') return 'Hazazom';
      if (idx === 0 && pl === 'hazar') return 'Hazar';
      return transliterateWordToPt(p);
    }).join('-');
  }

  if (clean.length <= 3) return clean;

  const s = clean
    .replace(/ph/g, 'f').replace(/Ph/g, 'F')
    .replace(/sh/g, 's').replace(/Sh/g, 'S')
    .replace(/th$/i, 'te')
    .replace(/th/g, 't').replace(/Th/g, 'T')
    .replace(/ch(?=[ei])/g, 'qu').replace(/Ch(?=[ei])/g, 'Qu')
    .replace(/ch(?=[aou])/g, 'c').replace(/Ch(?=[aou])/g, 'C')
    .replace(/ch$/i, 'que')
    .replace(/ck/g, 'c').replace(/kk/g, 'c')
    .replace(/k(?=[ei])/g, 'qu').replace(/K(?=[ei])/g, 'Qu')
    .replace(/k(?=[aou])/g, 'c').replace(/K(?=[aou])/g, 'C')
    .replace(/k$/i, 'que')
    .replace(/([bcdfghjklmnpqrstvwxz])y/gi, '$1i')
    .replace(/ah$/i, 'a')
    .replace(/eh$/i, 'e')
    .replace(/oh$/i, 'o')
    .replace(/uh$/i, 'u')
    .replace(/on$/i, 'om')
    .replace(/ee/g, 'e')
    .replace(/aa/g, 'a')
    .replace(/ll/g, 'l')
    .replace(/mm/g, 'm')
    .replace(/nn/g, 'n')
    .replace(/pp/g, 'p')
    .replace(/bb/g, 'b')
    .replace(/dd/g, 'd')
    .replace(/tt/g, 't')
    .replace(/zz/g, 'z')
    .replace(/cc/g, 'c');

  return s.charAt(0).toUpperCase() + s.slice(1);
}

function translatePlaceNameToPt(rawName, depth = 0) {
  const clean = cleanFriendlyName(rawName);
  if (!clean) return '';
  const low = clean.toLowerCase();
  if (PLACE_PT_MAP[low]) return PLACE_PT_MAP[low];
  if (COMMON_ENGLISH_WORD_PT[low]) return COMMON_ENGLISH_WORD_PT[low];
  if (depth > 4) return clean;

  // 1. Qualificador entre parênteses (ex.: Benjamin (Territory) -> Benjamim (Território))
  const parenM = /^(.+?)\s*\(([^)]+)\)$/.exec(clean);
  if (parenM && parenM[1] && parenM[2]) {
    const mainPt = translatePlaceNameToPt(parenM[1], depth + 1);
    const qualLow = parenM[2].trim().toLowerCase();
    const qualPt = PAREN_QUALIFIER_PT[qualLow] || translatePlaceNameToPt(parenM[2], depth + 1);
    return `${mainPt} (${qualPt})`;
  }

  // 2. Possessivo inglês com 's (ex.: Solomon's Portico -> Pórtico de Salomão)
  const possM = /^([A-Za-z-]+)'s\s+(.+)$/i.exec(clean);
  if (possM && possM[1] && possM[2]) {
    const ownerLow = possM[1].toLowerCase();
    const nounPt = translatePlaceNameToPt(possM[2], depth + 1);
    const ownerPt = NOUN_MODIFIER_PT[ownerLow]
      ? NOUN_MODIFIER_PT[ownerLow]
      : `de ${translatePlaceNameToPt(possM[1], depth + 1)}`;
    return `${nounPt} ${ownerPt}`;
  }

  // 3. Prefixos estruturais em inglês (ex.: Kingdom of Judah -> Reino de Judá)
  const prefixPatterns = [
    [/^kingdom\s+of\s+(.+)$/i, 'Reino de '],
    [/^empire\s+of\s+(.+)$/i, 'Império de '],
    [/^province\s+of\s+(.+)$/i, 'Província de '],
    [/^region\s+of\s+(.+)$/i, 'Região de '],
    [/^territory\s+of\s+(.+)$/i, 'Território de '],
    [/^district\s+of\s+(.+)$/i, 'Distrito de '],
    [/^tribe\s+of\s+(.+)$/i, 'Tribo de '],
    [/^city\s+of\s+the\s+(.+)$/i, 'Cidade do '],
    [/^city\s+of\s+(.+)$/i, 'Cidade de '],
    [/^town\s+of\s+(.+)$/i, 'Cidade de '],
    [/^village\s+of\s+(.+)$/i, 'Aldeia de '],
    [/^house\s+of\s+the\s+(.+)$/i, 'Casa do '],
    [/^house\s+of\s+(.+)$/i, 'Casa de '],
    [/^hall\s+of\s+the\s+(.+)$/i, 'Salão do '],
    [/^hall\s+of\s+(.+)$/i, 'Salão de '],
    [/^tower\s+of\s+the\s+(.+)$/i, 'Torre dos '],
    [/^tower\s+of\s+(.+)$/i, 'Torre de '],
    [/^wall\s+of\s+(.+)$/i, 'Muro de '],
    [/^gate\s+of\s+the\s+(.+)$/i, 'Porta da '],
    [/^gate\s+of\s+(.+)$/i, 'Porta de '],
    [/^garden\s+of\s+(.+)$/i, 'Jardim de '],
    [/^field\s+of\s+(.+)$/i, 'Campo de '],
    [/^forest\s+of\s+(.+)$/i, 'Bosque de '],
    [/^cave\s+of\s+(.+)$/i, 'Caverna de '],
    [/^rock\s+of\s+(.+)$/i, 'Rocha de '],
    [/^cliff\s+of\s+(.+)$/i, 'Penhasco de '],
    [/^altar\s+of\s+(.+)$/i, 'Altar de '],
    [/^pillar\s+of\s+(.+)$/i, 'Coluna de '],
    [/^tomb\s+of\s+(.+)$/i, 'Túmulo de '],
    [/^camp\s+of\s+(.+)$/i, 'Acampamento de '],
    [/^(?:mount|mt\.?)\s+(.+)$/i, 'Monte '],
    [/^mountains\s+of\s+(.+)$/i, 'Montes de '],
    [/^hill\s+country\s+of\s+(.+)$/i, 'Região Montanhosa de '],
    [/^hills\s+of\s+(.+)$/i, 'Colinas de '],
    [/^hill\s+of\s+(.+)$/i, 'Colina de '],
    [/^wilderness\s+of\s+(.+)$/i, 'Deserto de '],
    [/^desert\s+of\s+(.+)$/i, 'Deserto de '],
    [/^valley\s+of\s+(.+)$/i, 'Vale de '],
    [/^brook\s+(?:of\s+)?(.+)$/i, 'Ribeiro de '],
    [/^river\s+(?:of\s+)?(.+)$/i, 'Rio '],
    [/^stream\s+of\s+(.+)$/i, 'Riacho de '],
    [/^sea\s+of\s+(.+)$/i, 'Mar de '],
    [/^lake\s+of\s+(.+)$/i, 'Lago de '],
    [/^waters\s+of\s+(.+)$/i, 'Águas de '],
    [/^gulf\s+of\s+(.+)$/i, 'Golfo de '],
    [/^bay\s+of\s+(.+)$/i, 'Baía de '],
    [/^land\s+of\s+(.+)$/i, 'Terra de '],
    [/^plain\s+of\s+(.+)$/i, 'Planície de '],
    [/^plains\s+of\s+(.+)$/i, 'Campinas de '],
    [/^pool\s+of\s+(.+)$/i, 'Tanque de '],
    [/^well\s+of\s+(.+)$/i, 'Poço de '],
    [/^(?:spring|fountain)\s+of\s+(.+)$/i, 'Fonte de '],
    [/^ascent\s+of\s+(.+)$/i, 'Subida de '],
    [/^pass\s+of\s+(.+)$/i, 'Passagem de '],
    [/^fords\s+of\s+(.+)$/i, 'Vaus de '],
    [/^ford\s+of\s+(.+)$/i, 'Vau de '],
    [/^way\s+of\s+(.+)$/i, 'Caminho de '],
    [/^road\s+(?:to|of)\s+(.+)$/i, 'Estrada de '],
    [/^border\s+of\s+(.+)$/i, 'Fronteira de '],
    [/^coast\s+of\s+(.+)$/i, 'Costa de '],
    [/^island\s+of\s+(.+)$/i, 'Ilha de '],
    [/^daughter\s+(?:of\s+)?(.+)$/i, 'Filha de '],
    [/^heights\s+of\s+(.+)$/i, 'Alturas de '],
    [/^slopes\s+of\s+(.+)$/i, 'Encostas de '],
    [/^(?:oak|terebinth)\s+of\s+(.+)$/i, 'Carvalho de '],
    [/^stone\s+of\s+(.+)$/i, 'Pedra de '],
    [/^high\s+place\s+of\s+(.+)$/i, 'Lugar Alto de '],
    [/^threshing\s+floor\s+of\s+(.+)$/i, 'Eira de ']
  ];

  for (const [re, ptPrefix] of prefixPatterns) {
    const m = re.exec(clean);
    if (m && m[1]) {
      const rest = m[1].replace(/^the\s+/i, '').trim();
      return `${ptPrefix}${translatePlaceNameToPt(rest, depth + 1)}`;
    }
  }

  // 4. Sufixos estruturais em inglês com inversão (ex.: Beautiful Gate -> Porta Formosa, Broad Wall -> Muro Largo)
  for (const rule of SUFFIX_RULES) {
    const m = rule.re.exec(clean);
    if (!m || !m[1]) continue;
    const leftRaw = m[1].trim();
    const leftLow = leftRaw.toLowerCase();

    if (ADJECTIVE_PT[leftLow]) {
      const adj = ADJECTIVE_PT[leftLow][rule.gender] || ADJECTIVE_PT[leftLow].m;
      return `${rule.pt} ${adj}`;
    }
    if (NOUN_MODIFIER_PT[leftLow]) {
      return `${rule.pt} ${NOUN_MODIFIER_PT[leftLow]}`;
    }
    const leftPt = translatePlaceNameToPt(leftRaw, depth + 1);
    return rule.directName ? `${rule.pt} ${leftPt}` : `${rule.pt} de ${leftPt}`;
  }

  // 5. Expressões compostas restantes
  if (clean.includes(' ')) {
    const stopWords = new Set(['of', 'the', 'in', 'by', 'at', 'near', 'and']);
    return clean
      .split(/\s+/)
      .map((tok) => {
        const tl = tok.toLowerCase();
        if (tl === 'of') return 'de';
        if (tl === 'and') return 'e';
        if (tl === 'in' || tl === 'at') return 'em';
        if (stopWords.has(tl)) return '';
        return transliterateWordToPt(tok);
      })
      .filter(Boolean)
      .join(' ');
  }

  return transliterateWordToPt(clean);
}

function cleanAndTranslateSpatialText(raw, modifier = '') {
  let clean = cleanFriendlyName(raw);
  if (!clean || /^unknown\s+location$/i.test(clean) || /^unidentifiable$/i.test(clean)) {
    return '';
  }

  const withinM = /^within\s+([\d.,]+)\s*(km|miles?|m)\s+of\s+(.+)$/i.exec(clean);
  if (withinM) {
    const unit = /^mile/i.test(withinM[2]) ? 'milhas' : withinM[2].toLowerCase();
    return `a até ${withinM[1]} ${unit} de ${translatePlaceNameToPt(withinM[3])}`;
  }

  const modLow = String(modifier || '').trim().toLowerCase();
  const inM = /^(?:in|inside)\s+(?:the\s+)?(.+)$/i.exec(clean);
  if (inM) {
    const targetPt = translatePlaceNameToPt(inM[1]);
    return modLow === '<' ? targetPt : `em ${targetPt}`;
  }

  const nearM = /^(?:near|close\s+to)\s+(?:the\s+)?(.+)$/i.exec(clean);
  if (nearM) {
    const targetPt = translatePlaceNameToPt(nearM[1]);
    return modLow === 'near' ? targetPt : `próximo a ${targetPt}`;
  }

  const alongM = /^along\s+(?:the\s+)?(.+)$/i.exec(clean);
  if (alongM) {
    const targetPt = translatePlaceNameToPt(alongM[1]);
    return modLow === 'along' ? targetPt : `ao longo de ${targetPt}`;
  }

  const onM = /^on\s+(?:the\s+)?(.+)$/i.exec(clean);
  if (onM) {
    const targetPt = translatePlaceNameToPt(onM[1]);
    return modLow === 'on' ? targetPt : `sobre ${targetPt}`;
  }

  const dirM = /^(north|south|east|west|northeast|northwest|southeast|southwest)\s+of\s+(?:the\s+)?(.+)$/i.exec(clean);
  if (dirM) {
    const dirMap = {
      north: 'ao norte de',
      south: 'ao sul de',
      east: 'a leste de',
      west: 'a oeste de',
      northeast: 'a nordeste de',
      northwest: 'a noroeste de',
      southeast: 'a sudeste de',
      southwest: 'a sudoeste de'
    };
    const ptDir = dirMap[dirM[1].toLowerCase()] || 'próximo a';
    return `${ptDir} ${translatePlaceNameToPt(dirM[2])}`;
  }

  const betweenM = /^between\s+(.+?)\s+and\s+(.+)$/i.exec(clean);
  if (betweenM) {
    return `entre ${translatePlaceNameToPt(betweenM[1])} e ${translatePlaceNameToPt(betweenM[2])}`;
  }

  // Preserva topônimos arqueológicos modernos (Tell, Khirbet, Wadi, Ein, Horvat), traduzindo apenas lugares conhecidos
  const low = clean.toLowerCase();
  if (PLACE_PT_MAP[low]) return PLACE_PT_MAP[low];
  if (/^(?:tell|tel|khirbet|kh\.|hirbet|wadi|ein|ain|horvat|ras|jebel|deir|beit|beir|umm|qasr|birket|sheikh|abu)\b/i.test(clean)) {
    return clean;
  }
  return translatePlaceNameToPt(clean);
}

function classifyFeatureType(rawTypes, fallbackName = '') {
  const list = Array.isArray(rawTypes)
    ? rawTypes.map((t) => String(t || '').toLowerCase().trim()).filter(Boolean)
    : asStringArray(rawTypes).map((t) => t.toLowerCase());

  for (const t of list) {
    for (const def of FEATURE_TYPE_DEFS) {
      if (def.match.includes(t)) {
        return { code: def.code, labelPt: def.labelPt };
      }
    }
  }

  for (const t of list) {
    for (const def of FEATURE_TYPE_DEFS) {
      if (def.match.some((kw) => t.includes(kw))) {
        return { code: def.code, labelPt: def.labelPt };
      }
    }
  }

  const lowName = String(fallbackName || '').toLowerCase();
  if (/^(?:mount|mt\.?|hill)\b/.test(lowName)) return { code: 'mountain', labelPt: 'Monte / Colina' };
  if (/^(?:river|brook|stream|wadi)\b/.test(lowName)) return { code: 'river', labelPt: 'Rio / Ribeiro' };
  if (/^(?:sea|lake)\b/.test(lowName)) return { code: 'sea', labelPt: 'Mar / Lago' };
  if (/^(?:island)\b/.test(lowName)) return { code: 'island', labelPt: 'Ilha' };
  if (/^(?:valley)\b/.test(lowName)) return { code: 'valley', labelPt: 'Vale' };
  if (/^(?:wilderness|desert)\b/.test(lowName)) return { code: 'desert', labelPt: 'Deserto' };
  if (/^(?:well|spring|pool|waters)\b/.test(lowName)) return { code: 'water', labelPt: 'Fonte / Poço / Tanque' };
  if (/^(?:plain|plains|field|garden)\b/.test(lowName)) return { code: 'plain', labelPt: 'Planície / Campo' };
  if (/^(?:land|region|territory|kingdom)\b/.test(lowName)) return { code: 'region', labelPt: 'Região / Território' };

  return { code: 'other', labelPt: 'Localidade bíblica' };
}

function normalizePrecision(rawVal) {
  const s = String(rawVal || '').toLowerCase().trim();
  if (!s) return '';
  if (s.includes('precise') || s === 'certain' || s === 'exact') return 'precise';
  if (s.includes('center') || s.includes('centre')) return 'center';
  if (s.includes('rough') || s.includes('less-certain') || s.includes('approx') || s.includes('related')) return 'approx';
  if (s.includes('unlocated')) return 'unlocated';
  return '';
}

function parseLonLatValue(val) {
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
  if (typeof val === 'object') {
    const lat = Number(val.lat ?? val.latitude);
    const lng = Number(val.lon ?? val.lng ?? val.longitude);
    if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return { lat, lng };
    }
  }
  return null;
}

function computeGeoJsonCentroid(coords) {
  const pts = [];
  function collect(node) {
    if (!Array.isArray(node)) return;
    if (node.length >= 2 && typeof node[0] === 'number' && typeof node[1] === 'number') {
      pts.push([node[0], node[1]]);
      return;
    }
    for (const child of node) collect(child);
  }
  collect(coords);
  if (!pts.length) return null;
  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of pts) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  return { lat: (minLat + maxLat) / 2, lng: (minLng + maxLng) / 2 };
}

function readJsonlFile(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, 'utf8');
  const lines = raw.split(/\r?\n/);
  const rows = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      rows.push(JSON.parse(trimmed));
    } catch (err) {
      // Ignora linhas malformadas
    }
  }
  return rows;
}

function parseVerseRef(item) {
  const candidates = [];
  if (typeof item === 'string') {
    candidates.push(item);
  } else if (item && typeof item === 'object') {
    if (item.osis) candidates.push(String(item.osis));
    if (item.usfm) candidates.push(String(item.usfm));
    if (item.readable) candidates.push(String(item.readable));
    if (item.ref) candidates.push(String(item.ref));
  }

  for (const raw of candidates) {
    const firstPart = raw.split('-')[0].trim();
    const m = /^([1-3]?\s*[A-Za-z]+)[.\s]+(\d{1,3})[.:](\d{1,3})$/.exec(firstPart);
    if (!m) continue;
    const bookKey = m[1].replace(/\s+/g, '').toLowerCase();
    const book = BOOK_NUM_MAP[bookKey];
    const chapter = Number(m[2]);
    const verse = Number(m[3]);
    if (book && chapter > 0 && verse > 0) {
      return { book, chapter, verse };
    }
  }
  return null;
}

function inferRegionFromCoords(lat, lng) {
  if (lat >= 31.73 && lat <= 31.83 && lng >= 35.18 && lng <= 35.29) return 'jerusalem';
  if (lat >= 32.55 && lat <= 33.32 && lng >= 35.0 && lng <= 35.9) return 'galilee';
  if (lat >= 31.1 && lat <= 32.0 && lng >= 34.35 && lng <= 35.5) return 'judea';
  if (lat >= 32.0 && lat <= 32.55 && lng >= 34.7 && lng <= 35.6) return 'samaria';
  if (lat >= 29.4 && lat <= 33.3 && lng > 35.5 && lng <= 37.2) return 'transjordan';
  if (lat < 31.2 && lng >= 29.0 && lng <= 35.5) return lng < 32.6 ? 'egypt' : 'sinai';
  if (lat >= 33.2 && lat <= 36.8 && lng >= 35.0 && lng <= 38.2) return 'syria';
  if (lng > 38.2 && lng <= 47.0) return 'mesopotamia';
  if (lng > 47.0) return 'persia';
  if (lat >= 35.0 && lng >= 25.5 && lng < 36.5) return 'asia';
  if (lat >= 35.0 && lng >= 19.0 && lng < 25.5) return 'greece';
  if (lng < 19.0) return 'rome';
  return 'palestine';
}

function getIdentificationScore(ident) {
  if (!ident || typeof ident !== 'object') return 0;
  if (typeof ident.score === 'number') return ident.score;
  if (ident.score && typeof ident.score === 'object') {
    const t = Number(ident.score.time_total ?? ident.score.vote_total ?? ident.score.total);
    if (Number.isFinite(t)) return t;
  }
  const conf = Number(ident.confidence ?? ident.weight ?? 0);
  return Number.isFinite(conf) ? conf : 0;
}

function absorbExternalUrl(extLinks, rawUrl) {
  const url = String(rawUrl || '').trim();
  if (!url) return;

  const obM = /openbible\.info\/geo\/ancient\/([a-z0-9]+\/[^/?#\s]+)/i.exec(url);
  if (obM && obM[1]) {
    if (!extLinks.ob) extLinks.ob = obM[1];
    return;
  }

  const plM = /pleiades\.stoa\.org\/places\/(\d+)/i.exec(url);
  if (plM && plM[1]) {
    if (!extLinks.pl) extLinks.pl = plM[1];
    return;
  }

  const wdM = /wikidata\.org\/(?:entity|wiki)\/(Q\d+)/i.exec(url);
  if (wdM && wdM[1]) {
    if (!extLinks.wd) extLinks.wd = wdM[1];
    return;
  }

  const gnM = /geonames\.org\/(\d+)/i.exec(url);
  if (gnM && gnM[1]) {
    if (!extLinks.gn) extLinks.gn = gnM[1];
    return;
  }

  const dareM = /imperium\.ahlfeldt\.se\/places\/(\d+)/i.exec(url);
  if (dareM && dareM[1]) {
    if (!extLinks.dare) extLinks.dare = dareM[1];
  }
}

function collectLinksFromObject(extLinks, obj) {
  if (!obj || typeof obj !== 'object') return;
  if (obj.pleiades_id && /^\d+$/.test(String(obj.pleiades_id))) {
    if (!extLinks.pl) extLinks.pl = String(obj.pleiades_id);
  }
  if (obj.wikidata_id && /^Q\d+$/i.test(String(obj.wikidata_id))) {
    if (!extLinks.wd) extLinks.wd = String(obj.wikidata_id).toUpperCase();
  }
  if (obj.geonames_id && /^\d+$/.test(String(obj.geonames_id))) {
    if (!extLinks.gn) extLinks.gn = String(obj.geonames_id);
  }
  if (obj.recogitoUri) absorbExternalUrl(extLinks, obj.recogitoUri);
  if (obj.url) absorbExternalUrl(extLinks, obj.url);

  if (Array.isArray(obj.links)) {
    for (const lnk of obj.links) {
      if (typeof lnk === 'string') {
        absorbExternalUrl(extLinks, lnk);
      } else if (lnk && typeof lnk === 'object') {
        absorbExternalUrl(extLinks, lnk.identifier || lnk.url || lnk.href || '');
      }
    }
  } else if (obj.links && typeof obj.links === 'object') {
    for (const val of Object.values(obj.links)) {
      if (typeof val === 'string') absorbExternalUrl(extLinks, val);
    }
  }
}

async function fetchTheographicOptional(relPath) {
  for (const base of THEOGRAPHIC_BASES) {
    const url = `${base}/${relPath}`;
    try {
      const resp = await fetch(url, {
        signal: AbortSignal.timeout(45000),
        headers: { 'User-Agent': 'EstudoBiblicoApp-Builder/1.0' }
      });
      if (!resp.ok) continue;
      return await resp.json();
    } catch (err) {
      // Tenta próximo branch
    }
  }
  console.warn(`[build-bible-places] Aviso: Theographic ${relPath} indisponível; seguindo sem esse complemento.`);
  return null;
}

function writeFallbackAndExit(reason) {
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  if (!fs.existsSync(OUT_FILE)) {
    const emptyPayload = {
      v: 3,
      source: 'fallback',
      places: [],
      chapters: {}
    };
    fs.writeFileSync(OUT_FILE, JSON.stringify(emptyPayload), 'utf8');
  }
  if (!fs.existsSync(OUT_WATER_FILE)) {
    fs.writeFileSync(
      OUT_WATER_FILE,
      JSON.stringify({ type: 'FeatureCollection', source: 'fallback', waterCount: 0, regionCount: 0, features: [] }),
      'utf8'
    );
  }
  if (!fs.existsSync(OUT_PHOTOS_FILE)) {
    fs.writeFileSync(
      OUT_PHOTOS_FILE,
      JSON.stringify({ v: 1, source: 'fallback', totalPhotos: 0, placeCount: 0, byPlaceIdx: {} }),
      'utf8'
    );
  }
  console.warn(`::warning::${reason} — mantendo arquivos existentes ou fallbacks vazios.`);
}

async function buildDataset() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openbible-geo-'));
  try {
    console.log('[build-bible-places] Clonando OpenBible.info e baixando dados geoespaciais do Theographic...');

    const theoPlacesPromise = fetchTheographicOptional('json/places.json');
    const theoGeoPromise = fetchTheographicOptional('geo/bible-places.geojson');

    execFileSync('git', ['clone', '--depth', '1', OPENBIBLE_REPO_URL, tmpDir], {
      stdio: 'pipe',
      timeout: 90000
    });

    const [rawTheoPlaces, rawTheoGeo] = await Promise.all([theoPlacesPromise, theoGeoPromise]);

    const dataDir = path.join(tmpDir, 'data');
    const geometryRows = readJsonlFile(path.join(dataDir, 'geometry.jsonl'));
    const modernRows = readJsonlFile(path.join(dataDir, 'modern.jsonl'));
    const ancientRows = readJsonlFile(path.join(dataDir, 'ancient.jsonl'));
    const imageRows = readJsonlFile(path.join(dataDir, 'image.jsonl'));

    console.log(
      `[build-bible-places] OpenBible: ${ancientRows.length} antigos, ${modernRows.length} modernos, ` +
      `${geometryRows.length} geometrias, ${imageRows.length} imagens.`
    );

    const geomCoordsById = new Map();
    for (const g of geometryRows) {
      if (!g || !g.id) continue;
      const pt =
        parseLonLatValue(g.representative_point) ||
        parseLonLatValue(g.lonlat) ||
        (g.geometry && g.geometry.coordinates ? computeGeoJsonCentroid(g.geometry.coordinates) : null) ||
        (g.coordinates ? computeGeoJsonCentroid(g.coordinates) : null);
      if (pt) geomCoordsById.set(g.id, pt);
    }

    const modernById = new Map();
    const modernCoordsById = new Map();
    for (const m of modernRows) {
      if (!m || !m.id) continue;
      modernById.set(m.id, m);
      let pt =
        parseLonLatValue(m.lonlat) ||
        parseLonLatValue(m.representative_point) ||
        (m.geometry_id ? geomCoordsById.get(m.geometry_id) : null);
      if (!pt && Array.isArray(m.geometries)) {
        for (const gid of m.geometries) {
          const hit = geomCoordsById.get(typeof gid === 'string' ? gid : (gid && gid.id));
          if (hit) {
            pt = hit;
            break;
          }
        }
      }
      if (pt) modernCoordsById.set(m.id, pt);
    }

    const ancientById = new Map();
    for (const a of ancientRows) {
      if (a && a.id) ancientById.set(a.id, a);
    }

    const resolvedCoordsCache = new Map();
    const resolvedModernIdCache = new Map();

    function resolveAncientGeo(rec, visited = new Set()) {
      if (!rec || !rec.id) return { pt: null, modernId: '' };
      if (resolvedCoordsCache.has(rec.id)) {
        return {
          pt: resolvedCoordsCache.get(rec.id),
          modernId: resolvedModernIdCache.get(rec.id) || ''
        };
      }
      if (visited.has(rec.id)) return { pt: null, modernId: '' };
      visited.add(rec.id);

      let pt =
        parseLonLatValue(rec.lonlat) ||
        parseLonLatValue(rec.representative_point) ||
        (rec.geometry_id ? geomCoordsById.get(rec.geometry_id) : null);
      let modernId = '';

      if (!pt && Array.isArray(rec.identifications) && rec.identifications.length) {
        const sorted = rec.identifications
          .slice()
          .sort((a, b) => getIdentificationScore(b) - getIdentificationScore(a));

        for (const ident of sorted) {
          if (ident.modern_id && modernCoordsById.has(ident.modern_id)) {
            pt = modernCoordsById.get(ident.modern_id);
            modernId = ident.modern_id;
            break;
          }
          if (ident.id_source === 'modern' && ident.id && modernCoordsById.has(ident.id)) {
            pt = modernCoordsById.get(ident.id);
            modernId = ident.id;
            break;
          }
          pt =
            parseLonLatValue(ident.lonlat) ||
            (ident.geometry_id ? geomCoordsById.get(ident.geometry_id) : null);
          if (pt) break;

          if (Array.isArray(ident.resolutions)) {
            for (const res of ident.resolutions) {
              if (!res || typeof res !== 'object') continue;
              if (res.modern_id && modernCoordsById.has(res.modern_id)) {
                pt = modernCoordsById.get(res.modern_id);
                modernId = res.modern_id;
                break;
              }
              pt =
                parseLonLatValue(res.lonlat) ||
                (res.geometry_id ? geomCoordsById.get(res.geometry_id) : null);
              if (!pt && res.ancient_id && ancientById.has(res.ancient_id)) {
                const sub = resolveAncientGeo(ancientById.get(res.ancient_id), visited);
                pt = sub.pt;
                modernId = sub.modernId;
              }
              if (pt) break;
            }
          }
          if (pt) break;
        }
      }

      if (!pt && rec.modern_associations && typeof rec.modern_associations === 'object') {
        const entriesAssoc = Object.entries(rec.modern_associations).sort((a, b) => {
          const sa = typeof a[1] === 'number' ? a[1] : Number(a[1] && (a[1].score ?? a[1].time_total ?? 0));
          const sb = typeof b[1] === 'number' ? b[1] : Number(b[1] && (b[1].score ?? b[1].time_total ?? 0));
          return sb - sa;
        });
        for (const [mid] of entriesAssoc) {
          if (modernCoordsById.has(mid)) {
            pt = modernCoordsById.get(mid);
            modernId = mid;
            break;
          }
        }
      }

      resolvedCoordsCache.set(rec.id, pt || null);
      resolvedModernIdCache.set(rec.id, modernId);
      return { pt: pt || null, modernId };
    }

    // 1. Constrói registros-base a partir do OpenBible.info
    const entries = [];
    const chapters = {};
    const entryIndicesByNormName = new Map();
    let totalVerseLinks = 0;

    const indexEntryName = (norm, idx) => {
      if (!norm) return;
      let arr = entryIndicesByNormName.get(norm);
      if (!arr) {
        arr = [];
        entryIndicesByNormName.set(norm, arr);
      }
      if (!arr.includes(idx)) arr.push(idx);
    };

    for (const a of ancientRows) {
      const { pt: coords, modernId } = resolveAncientGeo(a);
      if (!coords) continue;

      const nameEn = cleanFriendlyName(a.friendly_id || a.name || '');
      if (!nameEn || isInternalRecordId(nameEn)) continue;

      const namePt = translatePlaceNameToPt(nameEn) || nameEn;
      const ft = classifyFeatureType(a.types, nameEn);
      const region = inferRegionFromCoords(coords.lat, coords.lng);
      const lat = Math.round(coords.lat * 10000) / 10000;
      const lng = Math.round(coords.lng * 10000) / 10000;

      const identInfo = extractIdentificationDetails(a, {
        modernById,
        ancientById,
        modernCoordsById,
        geomCoordsById,
        resolveAncientGeo,
        primaryCoords: { lat, lng },
        primaryModernId: modernId
      });

      const cleanModernName = cleanAndTranslateSpatialText(identInfo.modernName, identInfo.modifier);
      const cleanCandidates = (Array.isArray(identInfo.candidates) ? identInfo.candidates : []).map((cand) => {
        const cMod = cand[4] || '';
        const cNamePt = cleanAndTranslateSpatialText(cand[0], cMod) || cleanFriendlyName(cand[0]);
        const clearMod = /^(?:a até|em |próximo a|ao longo de|sobre |ao norte|ao sul|a leste|a oeste|a nordeste|a noroeste|a sudeste|a sudoeste|entre )/i.test(cNamePt);
        return [
          cNamePt,
          cand[1],
          cand[2],
          cand[3],
          clearMod ? '' : cMod,
          cand[5] || 0
        ];
      });

      const extLinks = {};
      if (a.id && a.url_slug) {
        extLinks.ob = `${a.id}/${a.url_slug}`;
      }
      collectLinksFromObject(extLinks, a);
      if (modernId && modernById.has(modernId)) {
        collectLinksFromObject(extLinks, modernById.get(modernId));
      }

      const aliasSet = new Set();
      const addAlias = (raw) => {
        const clean = cleanFriendlyName(raw);
        if (!clean || isInternalRecordId(clean)) return;
        const norm = normalizeKey(clean);
        if (!norm || norm === normalizeKey(namePt) || norm === normalizeKey(nameEn)) return;
        const ptForm = translatePlaceNameToPt(clean);
        if (ptForm && normalizeKey(ptForm) !== normalizeKey(namePt)) {
          aliasSet.add(ptForm);
        } else {
          aliasSet.add(clean);
        }
      };

      for (const extra of [
        ...asStringArray(a.also_called),
        ...asStringArray(a.alt_names),
        ...asStringArray(a.names),
        ...asStringArray(a.extra_names)
      ]) {
        addAlias(extra);
      }

      const idx = entries.length;
      const verses = Array.isArray(a.verses) ? a.verses : [];
      const seenVerseForPlace = new Set();
      for (const vItem of verses) {
        const ref = parseVerseRef(vItem);
        if (!ref) continue;
        const vSig = `${ref.book}:${ref.chapter}:${ref.verse}`;
        if (seenVerseForPlace.has(vSig)) continue;
        seenVerseForPlace.add(vSig);

        const chapKey = `${ref.book}:${ref.chapter}`;
        if (!chapters[chapKey]) chapters[chapKey] = {};
        const vKey = String(ref.verse);
        if (!chapters[chapKey][vKey]) chapters[chapKey][vKey] = [];
        chapters[chapKey][vKey].push(idx);
        totalVerseLinks++;
      }

      entries.push({
        idx,
        ancientId: String(a.id || ''),
        namePt,
        nameEn,
        lat,
        lng,
        infoPt: ft.labelPt,
        featureType: ft.code,
        region,
        aliases: aliasSet,
        partOfIdx: -1,
        nearSet: new Set(),
        extLinks,
        precision: '',
        confidence: identInfo.confidence,
        trend: identInfo.trend,
        modernName: cleanModernName,
        modifier: /^(?:a até|em |próximo a|ao longo de|sobre |ao norte|ao sul|a leste|a oeste|entre )/i.test(cleanModernName)
          ? ''
          : identInfo.modifier,
        radiusMeters: identInfo.radiusMeters,
        sourceCount: identInfo.sourceCount,
        candidates: cleanCandidates,
        primaryGeometryIds: identInfo.primaryGeometryIds,
        allModernIds: identInfo.allModernIds,
        verseCount: seenVerseForPlace.size,
        photoCount: 0
      });

      indexEntryName(normalizeKey(nameEn), idx);
      indexEntryName(normalizeKey(namePt), idx);
      for (const al of aliasSet) {
        indexEntryName(normalizeKey(al), idx);
      }
    }

    // 2. Mescla Theographic json/places.json
    const theoRecords = Array.isArray(rawTheoPlaces)
      ? rawTheoPlaces.map(unwrapRecord).filter(Boolean)
      : (rawTheoPlaces && Array.isArray(rawTheoPlaces.records)
          ? rawTheoPlaces.records.map(unwrapRecord).filter(Boolean)
          : []);

    const findBestEntryMatch = (nameCandidates, lat, lng, maxDistDeg = 1.4) => {
      const candidateIndices = new Set();
      for (const rawName of nameCandidates) {
        const norm = normalizeKey(cleanFriendlyName(rawName));
        if (!norm) continue;
        const hits = entryIndicesByNormName.get(norm);
        if (hits) {
          for (const i of hits) candidateIndices.add(i);
        }
      }
      if (!candidateIndices.size) return -1;

      const hasCoords = Number.isFinite(lat) && Number.isFinite(lng);
      let bestIdx = -1;
      let bestDist = Infinity;

      for (const i of candidateIndices) {
        const ent = entries[i];
        if (!hasCoords) {
          if (bestIdx < 0) bestIdx = i;
          continue;
        }
        const d = Math.hypot(ent.lat - lat, ent.lng - lng);
        if (d <= maxDistDeg && d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      return bestIdx;
    };

    const theoKeyToEntryIdx = new Map();
    const theoEnrichedRecords = [];
    let theoMatchedCount = 0;
    let theoAddedCount = 0;

    for (const rec of theoRecords) {
      const title = cleanFriendlyName(rec.displayTitle || rec.esvName || rec.kjvName || rec.name || '');
      if (!title || isInternalRecordId(title)) continue;

      const lat = Number(rec.latitude ?? rec.openBibleLat ?? rec.recogitoLat);
      const lng = Number(rec.longitude ?? rec.openBibleLong ?? rec.recogitoLon);
      const hasCoords = Number.isFinite(lat) && Number.isFinite(lng) &&
        lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;

      const rawNames = [
        rec.displayTitle,
        rec.esvName,
        rec.kjvName,
        rec.name,
        ...asStringArray(rec.otherNames)
      ].filter((v) => v && !isInternalRecordId(v));

      let entryIdx = findBestEntryMatch(rawNames, hasCoords ? lat : NaN, hasCoords ? lng : NaN, 1.4);

      if (entryIdx >= 0) {
        theoMatchedCount++;
        const ent = entries[entryIdx];

        const theoFt = classifyFeatureType(
          [...asStringArray(rec.featureSubType), ...asStringArray(rec.featureType)],
          title
        );
        if (ent.featureType === 'other' && theoFt.code !== 'other') {
          ent.featureType = theoFt.code;
          ent.infoPt = theoFt.labelPt;
        }

        const prec = normalizePrecision(rec.precision);
        if (prec && !ent.precision) ent.precision = prec;

        if (!ent.extLinks) ent.extLinks = {};
        collectLinksFromObject(ent.extLinks, rec);

        for (const rn of rawNames) {
          const clean = cleanFriendlyName(rn);
          if (!clean || isInternalRecordId(clean)) continue;
          const norm = normalizeKey(clean);
          if (norm && norm !== normalizeKey(ent.namePt) && norm !== normalizeKey(ent.nameEn)) {
            const pt = translatePlaceNameToPt(clean);
            if (pt && normalizeKey(pt) !== normalizeKey(ent.namePt)) {
              ent.aliases.add(pt);
            } else {
              ent.aliases.add(clean);
            }
          }
        }
      } else if (hasCoords && !asStringArray(rec.canonicalPlace).length) {
        theoAddedCount++;
        const namePt = translatePlaceNameToPt(title) || title;
        const ft = classifyFeatureType(
          [...asStringArray(rec.featureSubType), ...asStringArray(rec.featureType)],
          title
        );
        const extLinks = {};
        collectLinksFromObject(extLinks, rec);

        const aliasSet = new Set();
        for (const rn of rawNames) {
          const clean = cleanFriendlyName(rn);
          if (!clean || isInternalRecordId(clean)) continue;
          const norm = normalizeKey(clean);
          if (norm && norm !== normalizeKey(namePt) && norm !== normalizeKey(title)) {
            const pt = translatePlaceNameToPt(clean);
            aliasSet.add(pt || clean);
          }
        }

        entryIdx = entries.length;
        entries.push({
          idx: entryIdx,
          ancientId: '',
          namePt,
          nameEn: title,
          lat: Math.round(lat * 10000) / 10000,
          lng: Math.round(lng * 10000) / 10000,
          infoPt: ft.labelPt,
          featureType: ft.code,
          region: inferRegionFromCoords(lat, lng),
          aliases: aliasSet,
          partOfIdx: -1,
          nearSet: new Set(),
          extLinks,
          precision: normalizePrecision(rec.precision),
          confidence: null,
          trend: 0,
          modernName: '',
          modifier: '',
          radiusMeters: 0,
          sourceCount: 0,
          candidates: [],
          primaryGeometryIds: [],
          allModernIds: [],
          verseCount: 0,
          photoCount: 0
        });
        indexEntryName(normalizeKey(title), entryIdx);
        indexEntryName(normalizeKey(namePt), entryIdx);
      }

      if (entryIdx >= 0) {
        const keys = [rec._recordId, rec.id, rec.placeID, rec.placeLookup, title]
          .map((k) => String(k || '').trim())
          .filter(Boolean);
        for (const k of keys) {
          if (!theoKeyToEntryIdx.has(k)) theoKeyToEntryIdx.set(k, entryIdx);
        }
      }

      theoEnrichedRecords.push({ rec, entryIdx, title });
    }

    // 2b. Absorve aliases de canonicalPlace e relações partOf / parts / near / nearby
    for (const { rec, entryIdx, title } of theoEnrichedRecords) {
      for (const canonKey of asStringArray(rec.canonicalPlace)) {
        const cIdx = theoKeyToEntryIdx.get(canonKey);
        if (cIdx !== undefined && cIdx >= 0 && title && !isInternalRecordId(title)) {
          const cEnt = entries[cIdx];
          const normT = normalizeKey(title);
          if (normT && normT !== normalizeKey(cEnt.namePt) && normT !== normalizeKey(cEnt.nameEn)) {
            const ptT = translatePlaceNameToPt(title);
            if (ptT && normalizeKey(ptT) !== normalizeKey(cEnt.namePt)) {
              cEnt.aliases.add(ptT);
            } else {
              cEnt.aliases.add(title);
            }
          }
        }
      }

      if (entryIdx < 0) continue;
      const ent = entries[entryIdx];

      for (const pk of asStringArray(rec.partOf)) {
        const parentIdx = theoKeyToEntryIdx.get(pk);
        if (parentIdx !== undefined && parentIdx >= 0 && parentIdx !== entryIdx && ent.partOfIdx < 0) {
          ent.partOfIdx = parentIdx;
        }
      }

      for (const ck of asStringArray(rec.parts)) {
        const childIdx = theoKeyToEntryIdx.get(ck);
        if (childIdx !== undefined && childIdx >= 0 && childIdx !== entryIdx && entries[childIdx].partOfIdx < 0) {
          entries[childIdx].partOfIdx = entryIdx;
        }
      }

      for (const nk of [...asStringArray(rec.near), ...asStringArray(rec.nearby)]) {
        const nIdx = theoKeyToEntryIdx.get(nk);
        if (nIdx !== undefined && nIdx >= 0 && nIdx !== entryIdx) {
          ent.nearSet.add(nIdx);
          entries[nIdx].nearSet.add(entryIdx);
        }
      }
    }

    // 3. Mescla Theographic geo/bible-places.geojson
    const geoFeatures = (rawTheoGeo && Array.isArray(rawTheoGeo.features))
      ? rawTheoGeo.features
      : [];
    let geoMatchedCount = 0;

    for (const feat of geoFeatures) {
      if (!feat || typeof feat !== 'object') continue;
      const props = feat.properties || {};
      const title = cleanFriendlyName(props.title || props.name || '');
      const coords = feat.geometry && feat.geometry.coordinates
        ? computeGeoJsonCentroid(feat.geometry.coordinates)
        : null;

      const geoNames = [
        title,
        ...asStringArray(feat.names),
        ...asStringArray(props.names)
      ].filter((v) => v && !isInternalRecordId(v));

      const entryIdx = findBestEntryMatch(
        geoNames,
        coords ? coords.lat : NaN,
        coords ? coords.lng : NaN,
        1.4
      );
      if (entryIdx < 0) continue;

      geoMatchedCount++;
      const ent = entries[entryIdx];
      collectLinksFromObject(ent.extLinks, feat);
      collectLinksFromObject(ent.extLinks, props);

      const certainty = feat.geometry && feat.geometry.certainty;
      if (certainty && !ent.precision) {
        ent.precision = normalizePrecision(certainty);
      }

      for (const gn of geoNames) {
        const clean = cleanFriendlyName(gn);
        if (!clean || clean.length > 42 || isInternalRecordId(clean)) continue;
        const norm = normalizeKey(clean);
        if (norm && norm !== normalizeKey(ent.namePt) && norm !== normalizeKey(ent.nameEn)) {
          const pt = translatePlaceNameToPt(clean);
          ent.aliases.add(pt || clean);
        }
      }
    }

    // 4. Reforço hierárquico curado para grandes locais bíblicos caso tenham ficado sem partOfIdx
    for (const ent of entries) {
      if (ent.partOfIdx >= 0) continue;
      const fallbackParentName = CURATED_PART_OF_FALLBACK[normalizeKey(ent.nameEn)];
      if (!fallbackParentName) continue;
      const parentIdx = findBestEntryMatch([fallbackParentName], ent.lat, ent.lng, 5.5);
      if (parentIdx >= 0 && parentIdx !== ent.idx) {
        ent.partOfIdx = parentIdx;
      }
    }

    // 5. Remove qualquer ciclo acidental na árvore partOfIdx
    for (const ent of entries) {
      if (ent.partOfIdx < 0) continue;
      const visited = new Set([ent.idx]);
      let cur = ent.partOfIdx;
      let steps = 0;
      let hasCycle = false;
      while (cur >= 0 && steps < 12) {
        if (visited.has(cur)) {
          hasCycle = true;
          break;
        }
        visited.add(cur);
        cur = entries[cur] ? entries[cur].partOfIdx : -1;
        steps++;
      }
      if (hasCycle) {
        ent.partOfIdx = -1;
      }
    }

    // 6. Gera os arquivos auxiliares: corpos d'água reais + índice de fotos curadas
    const waterStats = buildWaterAndRegionGeometries(tmpDir, entries, geometryRows, OUT_WATER_FILE);
    const photoStats = buildOpenBiblePhotosIndex(imageRows, entries, ancientById, modernById, OUT_PHOTOS_FILE);

    // 7. Serializa tuplas compactas v3
    let withPartOf = 0;
    let withConfidence = 0;
    let withCandidates = 0;
    let withModernName = 0;
    let withRadius = 0;
    let withPhotos = 0;

    const placesCompact = entries.map((ent) => {
      const aliasArr = Array.from(ent.aliases)
        .filter((a) => a && !isInternalRecordId(a))
        .slice(0, 10);
      const nearArr = Array.from(ent.nearSet).slice(0, 6);
      const ext = {};
      if (ent.extLinks.ob) ext.ob = ent.extLinks.ob;
      if (ent.extLinks.pl) ext.pl = ent.extLinks.pl;
      if (ent.extLinks.wd) ext.wd = ent.extLinks.wd;
      if (ent.extLinks.gn) ext.gn = ent.extLinks.gn;
      if (ent.extLinks.dare) ext.dare = ent.extLinks.dare;

      if (ent.partOfIdx >= 0) withPartOf++;
      if (ent.confidence !== null && ent.confidence !== undefined) withConfidence++;
      if (Array.isArray(ent.candidates) && ent.candidates.length) withCandidates++;
      if (ent.modernName) withModernName++;
      if (ent.radiusMeters > 0) withRadius++;
      if (ent.photoCount > 0) withPhotos++;

      return [
        ent.namePt,                             // 0: nome em português
        ent.nameEn,                             // 1: nome original / inglês
        ent.lat,                                // 2: latitude WGS84
        ent.lng,                                // 3: longitude WGS84
        ent.infoPt,                             // 4: descrição curta em PT
        ent.region,                             // 5: região aproximada
        ent.featureType,                        // 6: tipo de feição canônico
        aliasArr,                               // 7: nomes alternativos / aliases
        ent.partOfIdx,                          // 8: índice do local-pai na hierarquia part-of (-1 se raiz)
        nearArr,                                // 9: índices de locais próximos
        Object.keys(ext).length ? ext : null,   // 10: links externos { ob, pl, wd, gn, dare }
        ent.precision || '',                    // 11: precisão textual
        ent.confidence,                         // 12: confiança acadêmica OpenBible (0..1000 ou null)
        ent.trend || 0,                         // 13: tendência histórica (-1 | 0 | 1)
        ent.modernName || '',                   // 14: nome moderno / sítio arqueológico
        ent.modifier || '',                     // 15: modificador espacial ('<'|'along'|'near'|'on'|'>'|'')
        ent.radiusMeters || 0,                  // 16: raio aproximado de incerteza em metros
        ent.sourceCount || 0,                   // 17: número de fontes bibliográficas citadas
        ent.candidates || [],                   // 18: candidatas alternativas [[nome, lat, lng, conf, mod, raio], ...]
        ent.photoCount || 0                     // 19: quantidade de fotos curadas em openbible-photos.json
      ];
    });

    fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
    const payload = {
      v: 3,
      source: 'OpenBible.info (CC-BY 4.0) + Theographic Bible Metadata (CC BY-SA 4.0)',
      places: placesCompact,
      chapters
    };
    const jsonText = JSON.stringify(payload);
    fs.writeFileSync(OUT_FILE, jsonText, 'utf8');

    const sizeKb = (Buffer.byteLength(jsonText, 'utf8') / 1024).toFixed(1);
    console.log(
      `[build-bible-places] Gerado ${OUT_FILE} v3 (${sizeKb} KB): ${placesCompact.length} lugares ` +
      `(Theographic=${theoMatchedCount}+${theoAddedCount}, GeoJSON=${geoMatchedCount}), ${totalVerseLinks} referências.`
    );
    console.log(
      `[build-bible-places] Auditoria v3 -> confiança:${withConfidence} | candidatas:${withCandidates} | ` +
      `sítioModerno:${withModernName} | raio:${withRadius} | partOf:${withPartOf} | comFotos:${withPhotos}`
    );
    console.log(
      `[build-bible-places] Corpos d'água/regiões (${OUT_WATER_FILE}): ${waterStats.count} feições ` +
      `(água=${waterStats.waterCount}, regiões=${waterStats.regionCount}, arquivosGeo=${waterStats.geoFilesFound}, ${waterStats.sizeKb} KB).`
    );
    console.log(
      `[build-bible-places] Fotos OpenBible (${OUT_PHOTOS_FILE}): ${photoStats.totalPhotos} fotos ` +
      `em ${photoStats.placeCount} locais (${photoStats.sizeKb} KB).`
    );

    const sampleChecks = ['Kingdom of Judah', 'Benjamin (Territory)', 'Broad Wall', 'Fish Gate', 'Beautiful Gate', 'Valley of Shaveh'];
    console.log(
      '[build-bible-places] Amostra tradução PT:',
      sampleChecks.map((s) => `${s} -> ${translatePlaceNameToPt(s)}`).join(' | ')
    );
  } catch (err) {
    writeFallbackAndExit(`Falha ao gerar base de localidades: ${err && err.message ? err.message : String(err)}`);
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch (err) {
      // Ignora erro na remoção do temporário
    }
  }
}

buildDataset();

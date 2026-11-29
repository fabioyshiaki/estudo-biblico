import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const REPO_URL = 'https://github.com/openbibleinfo/Bible-Geocoding-Data.git';
const OUT_FILE = path.resolve(process.cwd(), 'www/data/bible-places.json');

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

// Dicionário bíblico EN -> PT (ARA/ARC/NVI) para lugares frequentes, rotas do Êxodo, AT e NT
const PLACE_PT_MAP = {
  // Principais cidades e regiões
  'jerusalem': 'Jerusalém', 'salem': 'Salém', 'jebus': 'Jebus',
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

  // Rota do Êxodo e Deserto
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

  // Conquista, Juízes, Reino Unido e Dividido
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

  // Mesopotâmia, Impérios e Nações
  'eden': 'Éden', 'nod': 'Node', 'ararat': 'Ararate', 'shinar': 'Sinar',
  'babel': 'Babel', 'babylon': 'Babilônia', 'chaldea': 'Caldeia', 'ur': 'Ur',
  'haran': 'Harã', 'paddan-aram': 'Padã-Arã', 'mesopotamia': 'Mesopotâmia',
  'carchemish': 'Carquemis', 'nineveh': 'Nínive', 'assyria': 'Assíria',
  'calah': 'Calá', 'asshur': 'Assur', 'gozan': 'Gozã', 'habor': 'Habor',
  'persia': 'Pérsia', 'media': 'Média', 'elam': 'Elão', 'susa': 'Susã', 'shushan': 'Susã',
  'ecbatana': 'Ecbatana', 'achmetha': 'Acmeta', 'chebar': 'Quebar',
  'arabia': 'Arábia', 'sheba': 'Sabá', 'dedan': 'Dedã', 'kedar': 'Quedar',
  'ophir': 'Ofir', 'cush': 'Cuxe', 'ethiopia': 'Etiópia', 'libya': 'Líbia',
  'cyrene': 'Cirene', 'alexandria': 'Alexandria', 'tarshish': 'Társis', 'kittim': 'Quitim',

  // Novo Testamento e Viagens de Paulo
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
  'rome': 'Roma', 'italy': 'Itália', 'spain': 'Espanha', 'ptolemais': 'Ptolemaida',

  // Mares, Rios e Montes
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
  'mount zion': 'Monte Sião', 'zion': 'Sião', 'moriah': 'Moriá', 'mount moriah': 'Monte Moriá'
};

const TYPE_PT_MAP = {
  settlement: 'Localidade bíblica',
  'settlement in modern city': 'Localidade bíblica',
  city: 'Cidade bíblica',
  town: 'Vila bíblica',
  village: 'Aldeia bíblica',
  region: 'Região bíblica',
  territory: 'Território bíblico',
  people: 'Território / Povo bíblico',
  mountain: 'Monte bíblico',
  'mountain range': 'Cordilheira bíblica',
  hill: 'Colina bíblica',
  valley: 'Vale bíblico',
  wadi: 'Vale / Ribeiro bíblico',
  river: 'Rio bíblico',
  stream: 'Ribeiro bíblico',
  spring: 'Fonte / Nascente bíblica',
  well: 'Poço bíblico',
  water: 'Corpo d\'água bíblico',
  sea: 'Mar / Lago bíblico',
  lake: 'Lago bíblico',
  island: 'Ilha bíblica',
  desert: 'Deserto bíblico',
  wilderness: 'Deserto bíblico',
  plain: 'Planície bíblica',
  road: 'Caminho / Estrada bíblica',
  gate: 'Porta / Passagem bíblica',
  pool: 'Tanque bíblico',
  structure: 'Local / Estrutura bíblica',
  fortress: 'Fortaleza bíblica',
  harbor: 'Porto bíblico',
  altar: 'Altar / Lugar sagrado',
  cave: 'Caverna bíblica',
  field: 'Campo bíblico',
  garden: 'Jardim bíblico',
  forest: 'Bosque / Floresta bíblica'
};

function cleanFriendlyName(raw) {
  return String(raw || '')
    .replace(/\s+\d+$/, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function transliterateWordToPt(word) {
  const clean = String(word || '').trim();
  if (!clean) return '';
  const low = clean.toLowerCase();
  if (PLACE_PT_MAP[low]) return PLACE_PT_MAP[low];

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

  let s = clean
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

function translatePlaceNameToPt(rawName) {
  const clean = cleanFriendlyName(rawName);
  if (!clean) return '';
  const low = clean.toLowerCase();
  if (PLACE_PT_MAP[low]) return PLACE_PT_MAP[low];

  const prefixPatterns = [
    [/^(?:mount|mt\.?)\s+(.+)$/i, 'Monte '],
    [/^wilderness\s+of\s+(.+)$/i, 'Deserto de '],
    [/^desert\s+of\s+(.+)$/i, 'Deserto de '],
    [/^valley\s+of\s+(.+)$/i, 'Vale de '],
    [/^brook\s+(?:of\s+)?(.+)$/i, 'Ribeiro de '],
    [/^river\s+(?:of\s+)?(.+)$/i, 'Rio '],
    [/^sea\s+of\s+(.+)$/i, 'Mar de '],
    [/^waters\s+of\s+(.+)$/i, 'Águas de '],
    [/^land\s+of\s+(.+)$/i, 'Terra de '],
    [/^plain\s+of\s+(.+)$/i, 'Planície de '],
    [/^plains\s+of\s+(.+)$/i, 'Campinas de '],
    [/^hill\s+of\s+(.+)$/i, 'Colina de '],
    [/^pool\s+of\s+(.+)$/i, 'Tanque de '],
    [/^gate\s+of\s+(.+)$/i, 'Porta de '],
    [/^well\s+of\s+(.+)$/i, 'Poço de '],
    [/^spring\s+of\s+(.+)$/i, 'Fonte de '],
    [/^ascent\s+of\s+(.+)$/i, 'Subida de '],
    [/^way\s+of\s+(.+)$/i, 'Caminho de '],
    [/^border\s+of\s+(.+)$/i, 'Fronteira de '],
    [/^coast\s+of\s+(.+)$/i, 'Costa de '],
    [/^island\s+of\s+(.+)$/i, 'Ilha de ']
  ];

  for (const [re, ptPrefix] of prefixPatterns) {
    const m = re.exec(clean);
    if (m && m[1]) {
      return `${ptPrefix}${translatePlaceNameToPt(m[1])}`;
    }
  }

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
    return null;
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

function getTypeLabelPt(types) {
  if (!Array.isArray(types) || !types.length) return 'Localidade bíblica';
  for (const t of types) {
    const low = String(t || '').toLowerCase().trim();
    if (TYPE_PT_MAP[low]) return TYPE_PT_MAP[low];
  }
  return 'Localidade bíblica';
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

function writeFallbackAndExit(reason) {
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  if (fs.existsSync(OUT_FILE)) {
    console.warn(`::warning::${reason} — mantendo ${OUT_FILE} existente.`);
    return;
  }
  const emptyPayload = {
    v: 1,
    source: 'fallback',
    places: [],
    chapters: {}
  };
  fs.writeFileSync(OUT_FILE, JSON.stringify(emptyPayload), 'utf8');
  console.warn(`::warning::${reason} — gerado arquivo de fallback vazio em ${OUT_FILE}.`);
}

function buildDataset() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openbible-geo-'));
  try {
    console.log('[build-bible-places] Clonando OpenBible.info Bible-Geocoding-Data...');
    execFileSync('git', ['clone', '--depth', '1', REPO_URL, tmpDir], {
      stdio: 'pipe',
      timeout: 90000
    });

    const dataDir = path.join(tmpDir, 'data');
    const geometryRows = readJsonlFile(path.join(dataDir, 'geometry.jsonl'));
    const modernRows = readJsonlFile(path.join(dataDir, 'modern.jsonl'));
    const ancientRows = readJsonlFile(path.join(dataDir, 'ancient.jsonl'));

    console.log(
      `[build-bible-places] Lidos: ${ancientRows.length} antigos, ${modernRows.length} modernos, ${geometryRows.length} geometrias.`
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

    const modernCoordsById = new Map();
    for (const m of modernRows) {
      if (!m || !m.id) continue;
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
    function resolveAncientCoords(rec, visited = new Set()) {
      if (!rec || !rec.id) return null;
      if (resolvedCoordsCache.has(rec.id)) return resolvedCoordsCache.get(rec.id);
      if (visited.has(rec.id)) return null;
      visited.add(rec.id);

      let pt =
        parseLonLatValue(rec.lonlat) ||
        parseLonLatValue(rec.representative_point) ||
        (rec.geometry_id ? geomCoordsById.get(rec.geometry_id) : null);

      if (!pt && Array.isArray(rec.identifications) && rec.identifications.length) {
        const sorted = rec.identifications
          .slice()
          .sort((a, b) => getIdentificationScore(b) - getIdentificationScore(a));

        for (const ident of sorted) {
          pt =
            parseLonLatValue(ident.lonlat) ||
            (ident.modern_id ? modernCoordsById.get(ident.modern_id) : null) ||
            (ident.geometry_id ? geomCoordsById.get(ident.geometry_id) : null);
          if (pt) break;

          if (Array.isArray(ident.resolutions)) {
            for (const res of ident.resolutions) {
              if (!res || typeof res !== 'object') continue;
              pt =
                parseLonLatValue(res.lonlat) ||
                (res.modern_id ? modernCoordsById.get(res.modern_id) : null) ||
                (res.geometry_id ? geomCoordsById.get(res.geometry_id) : null);
              if (!pt && res.ancient_id && ancientById.has(res.ancient_id)) {
                pt = resolveAncientCoords(ancientById.get(res.ancient_id), visited);
              }
              if (pt) break;
            }
          }
          if (pt) break;
        }
      }

      if (!pt && rec.modern_associations && typeof rec.modern_associations === 'object') {
        const entries = Object.entries(rec.modern_associations).sort((a, b) => {
          const sa = typeof a[1] === 'number' ? a[1] : Number(a[1] && (a[1].score ?? a[1].time_total ?? 0));
          const sb = typeof b[1] === 'number' ? b[1] : Number(b[1] && (b[1].score ?? b[1].time_total ?? 0));
          return sb - sa;
        });
        for (const [mid] of entries) {
          if (modernCoordsById.has(mid)) {
            pt = modernCoordsById.get(mid);
            break;
          }
        }
      }

      resolvedCoordsCache.set(rec.id, pt || null);
      return pt || null;
    }

    const places = [];
    const chapters = {};
    let totalVerseLinks = 0;

    for (const a of ancientRows) {
      const coords = resolveAncientCoords(a);
      if (!coords) continue;

      const nameEn = cleanFriendlyName(a.friendly_id || a.name || '');
      if (!nameEn) continue;

      const namePt = translatePlaceNameToPt(nameEn) || nameEn;
      const infoPt = getTypeLabelPt(a.types);
      const region = inferRegionFromCoords(coords.lat, coords.lng);

      const lat = Math.round(coords.lat * 10000) / 10000;
      const lng = Math.round(coords.lng * 10000) / 10000;

      const placeIdx = places.length;
      places.push([namePt, nameEn, lat, lng, infoPt, region]);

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
        chapters[chapKey][vKey].push(placeIdx);
        totalVerseLinks++;
      }
    }

    fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
    const payload = {
      v: 1,
      source: 'OpenBible.info Bible Geocoding Data (CC-BY)',
      places,
      chapters
    };
    const jsonText = JSON.stringify(payload);
    fs.writeFileSync(OUT_FILE, jsonText, 'utf8');

    const sizeKb = (Buffer.byteLength(jsonText, 'utf8') / 1024).toFixed(1);
    const ex1320 = (chapters['2:13'] && chapters['2:13']['20']) || [];
    const ex1320Names = ex1320.map((idx) => `${places[idx][0]} (${places[idx][1]})`);

    console.log(
      `[build-bible-places] Gerado ${OUT_FILE}: ${places.length} lugares, ${totalVerseLinks} referências, ${sizeKb} KB.`
    );
    console.log(`[build-bible-places] Verificação Êx 13:20 -> ${ex1320Names.join(', ') || 'nenhum'}`);
  } catch (err) {
    writeFallbackAndExit(`Falha ao gerar base OpenBible.info: ${err && err.message ? err.message : String(err)}`);
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch (err) {
      // Ignora erro na remoção do temporário
    }
  }
}

buildDataset();

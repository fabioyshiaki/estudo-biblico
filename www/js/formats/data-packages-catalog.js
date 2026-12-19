/**
 * Catálogo de pacotes de dados opcionais baixáveis (Semântica, Categorização e Tópicos).
 *
 * Auditoria de 16/12/2026 dos 16 bancos indicados pelo Fabio: só entram aqui os
 * aprovados com licença clara, URL oficial estável e valor sem repetir o que o
 * app já tem. Os descartados e motivos estão no manual e no AGENTS.md §4.10.
 *
 * Cada pacote: baixar só por toque, extrair no aparelho, guardar no IndexedDB
 * e usar offline. Crédito/licença exibidos na tela de pacotes e nas aplicações.
 */

// Abreviações inglesas usadas pelo índice de Nave -> número do livro (1-66).
export const NAVE_BOOK_ABBR = {
  Ge: 1, Ex: 2, Le: 3, Nu: 4, De: 5, Jos: 6, Jud: 7, Ru: 8, '1Sa': 9, '2Sa': 10,
  '1Ki': 11, '2Ki': 12, '1Ch': 13, '2Ch': 14, Ezr: 15, Ne: 16, Es: 17, Job: 18,
  Ps: 19, Pr: 20, Ec: 21, So: 22, Isa: 23, Jer: 24, La: 25, Eze: 26, Da: 27,
  Ho: 28, Joe: 29, Am: 30, Ob: 31, Jon: 32, Mic: 33, Na: 34, Hab: 35, Zep: 36,
  Hag: 37, Zec: 38, Mal: 39, Mt: 40, Mr: 41, Lu: 42, Joh: 43, Ac: 44, Ro: 45,
  '1Co': 46, '2Co': 47, Ga: 48, Eph: 49, Php: 50, Col: 51, '1Th': 52, '2Th': 53,
  '1Ti': 54, '2Ti': 55, Tit: 56, Phm: 57, Heb: 58, Jas: 59, '1Pe': 60, '2Pe': 61,
  '1Jo': 62, '2Jo': 63, '3Jo': 64, Jude: 65, Re: 66
};

/** Converte "Ex32:19,25; Mt14:6" em [{book, chapter, verse}] (primeiro versículo de cada trecho). */
export function parseNaveRefs(text) {
  const refs = [];
  String(text || '').split(';').forEach((part) => {
    const m = /^\s*([1-3]?[A-Za-z]+)\s*(\d+):(\d+)/.exec(part);
    if (!m) return;
    const book = NAVE_BOOK_ABBR[m[1]];
    if (!book) return;
    refs.push({ book, chapter: Number(m[2]), verse: Number(m[3]) });
  });
  return refs;
}

/**
 * Banco do Nave traduzido para pt-BR (padrão ARC), módulo de Aplicações
 * NaveTopicos_PT_ARC.ebapp no tablet — fora do aplicativo. Cada registro traz o
 * nome traduzido e o original em inglês (busca nos dois idiomas); os ids
 * são os mesmos da fonte, então favoritos/recentes antigos continuam.
 */
function normalizeNavePt(rows) {
  // Formato compacto do arquivo embutido (arrays, p/ caber no aplicativo):
  // [id, nome, nomeOriginal, codigo, [[rotulo, rotuloOriginal, descricao, refsTexto], ...]]
  // A versão completa legível, com descricaoOriginal e refs expandidas,
  // é o banco entregue a Fabio (nave-topicos-ptbr.json).
  const records = (Array.isArray(rows) ? rows : []).map((row) => {
    const subs = Array.isArray(row[4]) ? row[4] : [];
    const subtopics = subs.map((s) => ({
      label: String(s[0] || ''),
      labelOriginal: String(s[1] || ''),
      description: String(s[2] || ''),
      descriptionOriginal: '',
      refsText: String(s[3] || ''),
      refs: parseNaveRefs(s[3])
    }));
    return {
      id: String(row[0]),
      name: String(row[1] || ''),
      nameOriginal: String(row[2] || ''),
      code: String(row[3] || ''),
      subtopics,
      refCount: subtopics.reduce((acc, s) => acc + s.refs.length, 0)
    };
  });
  return records.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export const DATA_PACKAGES_CATALOG = Object.freeze([
  {
    id: 'nave-topicos',
    title: 'Índice Tópico de Nave (traduzido — padrão ARC)',
    description: 'O clássico índice tópico de Orville Nave traduzido para o português: 4.673 tópicos, 22.560 subtópicos e 61.621 referências, com nomes e termos na forma da Almeida Revista e Corrigida (ARC) nas passagens citadas. Módulo de Aplicações (.ebapp) instalado no tablet; a busca encontra em português e também pelo nome original em inglês.',
    sourceUrl: 'https://github.com/rdtaylorjr/ecce',
    license: 'Obra de Nave em domínio público (arquivos do JustVerses.com); tradução pt-BR do aplicativo',
    credit: "Orville J. Nave, Nave's Topical Bible; tradução para português com a ARC como padrão",
    sizeBytes: 2923638,
    recordCount: 4673,
    format: 'json',
    recordsPath: 'topicos',
    ebappId: 'nave-topicos',
    normalize: normalizeNavePt
  },
  {
    id: 'catena-patristica',
    title: 'Catena Patrística (inglês — domínio público)',
    description: 'Citações históricas ligadas a cada versículo: 104.745 citações únicas em inglês (traduções em domínio público da base HistoricalChristianFaith/Commentaries-Database; não é o original grego/latim), 116.082 ligações. Trechos protegidos/fair use ficaram fora e estão listados no manifesto do módulo. Módulo de Aplicações (.ebapp) instalado no tablet; aparece em Comentários como fonte especial paginada, com tradução para português sob demanda citação a citação e citação bíblica pelo texto exato da ARC. SHA-256 do arquivo: 2ae612ac50c356d37f2e396521bf3780199574c38b81ae561aa9e545878f0b98',
    sourceUrl: 'https://github.com/HistoricalChristianFaith/Commentaries-Database',
    license: 'Compilação e traduções em domínio público; excluidas por licença listadas no manifesto do módulo',
    credit: 'HistoricalChristianFaith/Commentaries-Database',
    sizeBytes: 130416640,
    recordCount: 104745,
    format: 'ebapp',
    ebappId: 'catena-patristica',
    sha256: '2ae612ac50c356d37f2e396521bf3780199574c38b81ae561aa9e545878f0b98'
  },
  {
    id: 'renderizacoes-pt',
    title: 'Renderizações em português por lexema',
    description: 'Como traduções em português renderizam cada lexema hebraico/grego: 374.823 pares lexema→forma, 14.039 lexemas, 114.904 formas, de 9 edições em português agrupadas (a ARC não está confirmada entre elas — não é a ARC), ancorado no lexema MACULA com Strong derivado, frequência por método, edições e confiança; busca reversa português → lexema. Módulo de Aplicações (.ebapp) instalado no tablet; aparece no Texto Original. SHA-256 do arquivo: 908dde45156b35172bb55aa6e6679da180208d68a4f4e2c36c83686113b5c988',
    sourceUrl: 'https://huggingface.co/datasets/bcv-commons/lexeme-alignments',
    license: 'CC0 1.0 (domínio público)',
    credit: 'bcv-commons/lexeme-alignments, partição portuguesa',
    sizeBytes: 36503552,
    recordCount: 374823,
    format: 'ebapp',
    ebappId: 'renderizacoes-pt',
    sha256: '908dde45156b35172bb55aa6e6679da180208d68a4f4e2c36c83686113b5c988'  },
  {
    id: 'alinhamentos-jfa11',
    title: 'Alinhamentos SBLGNT → Almeida 1911 (JFA11)',
    description: 'Alinhamento palavra a palavra do grego SBLGNT para a Almeida 1911 (JFA11, domínio público; NÃO é a ARC moderna), só Novo Testamento: 99.258 registros, 7.937 versículos, processo transfer do espanhol RVR09. Módulo de Aplicações (.ebapp) instalado no tablet; aparece em Estúdio Visual → Consulta e Alinhamentos. SHA-256: 83ffc4672aa2f1e5354cb33d83be51a17955b3c4994ef3b14922fcfc62a42a75',
    sourceUrl: 'https://github.com/Clear-Bible/Alignments',
    license: 'CC BY 4.0 (alinhamento e SBLGNT); texto JFA11 domínio público',
    credit: 'BiblioNexus/Clear-Bible Alignments',
    sizeBytes: 7204864,
    recordCount: 99258,
    format: 'ebapp',
    ebappId: 'alinhamentos-jfa11',
    sha256: '83ffc4672aa2f1e5354cb33d83be51a17955b3c4994ef3b14922fcfc62a42a75'
  },
  {
    id: 'consulta-ult-ust',
    title: 'Consulta unfoldingWord (ULT/UST/ULB)',
    description: 'Textos de consulta unfoldingWord/Door43, nunca citação padrão (a ARC é o padrão): ULB pt-BR v6.9 completa (66 livros, 31.097 versículos), ULT inglês (31.103) e UST inglês (30.976) no original declarado — não existe ULT/UST em pt-BR. Módulo de Aplicações (.ebapp); aparece em Estúdio Visual → Consulta e Alinhamentos. SHA-256: ee9628108503e3fd5c36e53a03785fd51a63e8ad332d4a8bb1ca8e699b1da452',
    sourceUrl: 'https://www.unfoldingword.org/ult',
    license: 'CC BY-SA 4.0',
    credit: 'unfoldingWord/Door43',
    sizeBytes: 18587648,
    recordCount: 93176,
    format: 'ebapp',
    ebappId: 'consulta-ult-ust',
    sha256: 'ee9628108503e3fd5c36e53a03785fd51a63e8ad332d4a8bb1ca8e699b1da452'
  },
  {
    id: 'ubs-open-license',
    title: 'UBS Open License (HOTTP e dicionários semânticos)',
    description: 'Dicionários semânticos hebraico/grego em português oficial UBS, HOTTP 4.515 entradas com tradução de trabalho, léxicos fauna/flora/realia, paralelas e rotas. Imagens fora por licença heterogênea. Módulo de Aplicações (.ebapp). SHA-256: a515646aa178059ff980bc27a7d53f08f822db9692ceed9b29fbb6bfcc6a345d',
    sourceUrl: 'https://github.com/ubsicap/ubs-open-license',
    license: 'CC BY-SA 4.0',
    credit: 'United Bible Societies',
    sizeBytes: 82714624,
    recordCount: 4515,
    format: 'ebapp',
    ebappId: 'ubs-open-license',
    sha256: 'a515646aa178059ff980bc27a7d53f08f822db9692ceed9b29fbb6bfcc6a345d'
  },
  {
    id: 'cntr-manuscritos',
    title: 'Manuscritos gregos antigos (CNTR)',
    description: '189 testemunhas pré-400, 42.492 versículos, 721.965 tokens com danos/correções/nomina sacra; imagens sob demanda no site (não CC). Módulo de Aplicações (.ebapp). SHA-256: eb13e012f734b5cdbb6456093a2b8c43d16bb10176a15d84b26384f27370b6c6',
    sourceUrl: 'https://github.com/Center-for-New-Testament-Restoration/transcriptions',
    license: 'CC BY-SA 4.0 (transcrições); CC BY 4.0 (textos)',
    credit: 'Alan Bunning / CNTR',
    sizeBytes: 43802624,
    recordCount: 189,
    format: 'ebapp',
    ebappId: 'cntr-manuscritos',
    sha256: 'eb13e012f734b5cdbb6456093a2b8c43d16bb10176a15d84b26384f27370b6c6'
  },
  {
    id: 'estradas-lugares-antigos',
    title: 'Estradas romanas e lugares antigos (Itiner-e/Pleiades)',
    description: '14.769 segmentos de estradas romanas com certeza por segmento e 42.460 lugares Pleiades. Módulo de Aplicações (.ebapp). SHA-256: e2407beaeda9fbec96045dffe55605b981d296dde844a62a23ef12e77502335a',
    sourceUrl: 'https://itiner-e.org',
    license: 'CC BY 4.0 (Itiner-e); CC BY 3.0 (Pleiades)',
    credit: 'Itiner-e; Pleiades',
    sizeBytes: 16416768,
    recordCount: 14769,
    format: 'ebapp',
    ebappId: 'estradas-lugares-antigos',
    sha256: 'e2407beaeda9fbec96045dffe55605b981d296dde844a62a23ef12e77502335a'
  },
  {
    id: 'epigrafia-antiga',
    title: 'Epigrafia antiga (IIP + EDH)',
    description: '5.552 inscrições do Levante (IIP, CC BY-NC) e 82.450 latinas (EDH, CC BY-SA); imagens sob demanda. Uso não comercial pela parte IIP. Módulo de Aplicações (.ebapp). SHA-256: 0c466780f517f01eb10f43983b6e9f1043e6e7a241e19b1ce06b66ce4f5a19f5',
    sourceUrl: 'https://www.inscriptionsisraelpalestine.org',
    license: 'CC BY-NC 4.0 (IIP); CC BY-SA 4.0 (EDH)',
    credit: 'IIP/Brown University; EDH/Heidelberg',
    sizeBytes: 121024512,
    recordCount: 88002,
    format: 'ebapp',
    ebappId: 'epigrafia-antiga',
    sha256: '0c466780f517f01eb10f43983b6e9f1043e6e7a241e19b1ce06b66ce4f5a19f5'
  },
  {
    id: 'versoes-orientais',
    title: 'Versões orientais (Peshitta, copta, Samaritano, Alepo)',
    description: 'Peshitta AT, Sedra, copta saídico/boárico, Pentateuco Samaritano e MAM Alepo; NC declarado onde couber, Targuns fora por conflito de licença. Módulo grande de Aplicações (.ebapp), baixar sob demanda. SHA-256: c307dd0af3b8b7b82d59996bad76c55d55b0dd69fa1c50da604fa6552afbb14f',
    sourceUrl: 'https://github.com/ETCBC/peshitta',
    license: 'CC BY-NC 4.0 (Peshitta/Sedra/Samaritano); CC BY-SA (copta/MAM)',
    credit: 'ETCBC; Beth Mardutho; SCRIPTORIUM; DT-UCPH; MAM',
    sizeBytes: 472076288,
    recordCount: 103385,
    format: 'ebapp',
    ebappId: 'versoes-orientais',
    sha256: 'c307dd0af3b8b7b82d59996bad76c55d55b0dd69fa1c50da604fa6552afbb14f'
  },
  {
    id: 'unfoldingword-notas',
    title: 'Notas, perguntas e termos unfoldingWord',
    description: 'Notas/perguntas/termos pt-BR de 2017 (63.787/14.916/1.051) + inglês v93 integral declarado por linha. Módulo de Aplicações (.ebapp). SHA-256: cbfd54f66112ee5b0afccfb60539ece2cd9dac3972231c3ed2cfff467302e90a',
    sourceUrl: 'https://git.door43.org/unfoldingWord',
    license: 'CC BY-SA 4.0',
    credit: 'unfoldingWord/Door43',
    sizeBytes: 88903680,
    recordCount: 80954,
    format: 'ebapp',
    ebappId: 'unfoldingword-notas',
    sha256: 'cbfd54f66112ee5b0afccfb60539ece2cd9dac3972231c3ed2cfff467302e90a'
  },
  {
    id: 'moedas-fotos-museus',
    title: 'Moedas, fotos históricas e museus',
    description: '11.931 tipos de moeda, 22.902 exemplares (imagem só com licença liberada), 8.687 fotos Matson/LOC e 12.588 objetos Met/Cleveland/Smithsonian; imagens sob demanda. Módulo de Aplicações (.ebapp). SHA-256: be6644057de5c62049736a6fc2484fe5b64949e2b5be085e40631a8ab4d30619',
    sourceUrl: 'https://canoanumis.org',
    license: 'ODbL 1.0 (CANOA); sem restrições conhecidas (Matson); CC0 (museus)',
    credit: 'CANOA/Nomisma; Library of Congress; Met/Cleveland/Smithsonian',
    sizeBytes: 29356032,
    recordCount: 11931,
    format: 'ebapp',
    ebappId: 'moedas-fotos-museus',
    sha256: 'be6644057de5c62049736a6fc2484fe5b64949e2b5be085e40631a8ab4d30619'
  },
  {
    id: 'lxx-morfologia',
    title: 'Morfologia da Septuaginta de Rahlfs (lxx-morph)',
    description: '59 livros, 30.603 versículos, 623.440 tokens com lema/análise/classe e procedência, 24.365 pares MT↔LXX e 426.666 ligações palavra a palavra; nomes em português padrão ARC, grego intacto. Módulo de Aplicações (.ebapp). SHA-256: 3b389b7c8444d05c0ec73aa6ea247697b68de53dcba400ce394705963eabe1b3',
    sourceUrl: 'https://github.com/OpenScriptorium/lxx-morph',
    license: 'CC BY 4.0 (dados); Rahlfs 1935 domínio público',
    credit: 'Seth Kushniryk / OpenScriptorium; edição digital Eliran Wong',
    sizeBytes: 56938496,
    recordCount: 623440,
    format: 'ebapp',
    ebappId: 'lxx-morfologia',
    sha256: '3b389b7c8444d05c0ec73aa6ea247697b68de53dcba400ce394705963eabe1b3'
  },
  {
    id: 'christian-pure',
    title: 'Christian Pure (céu, Páscoa, eventos naturais e mais)',
    description: '8 conjuntos aprovados na auditoria: céu de Jerusalém e Páscoa (modelo/inferência rotulados), eventos naturais (CC BY-SA na seção), autoria tradição × NABRE, frases não bíblicas, cópias mais antigas do NT e candidatos ao monte Sinai; 13 conjuntos fora declarados no manifesto. Módulo de Aplicações (.ebapp). SHA-256: 0bc88c66bea426f09eb10a133d7b2bb3968a7bd6d6bb42440e2ff0e8d15685cc',
    sourceUrl: 'https://github.com/christianpure/bible-data',
    license: 'CC0 (céu/Páscoa); CC BY 4.0; CC BY-SA 4.0 (eventos naturais)',
    credit: 'Christian Pure (DOI 10.5281/zenodo.24396556); INTF; GeoNames',
    sizeBytes: 10018816,
    recordCount: 8,
    format: 'ebapp',
    ebappId: 'christian-pure',
    sha256: '0bc88c66bea426f09eb10a133d7b2bb3968a7bd6d6bb42440e2ff0e8d15685cc'
  },
  {
    id: 'sankey-secoes',
    title: 'Sankey de Seções (perícopes)',
    description: 'Como 20 traduções inglesas dividem os 66 livros em seções (perícopes): 12.648 seções distintas, altura da barra = traduções com título no versículo, banda = onde a seção termina. Rótulos em português padrão ARC; divisões e versificação são da fonte, não da ARC. Módulo de Aplicações (.ebapp); aparece em Estúdio Visual → Sankey de Seções. SHA-256: 8d38bcb4123a6ea4169eb4b6fbccc448a51319939710d8e3d1314596ad107cf6',
    sourceUrl: 'https://www.openbible.info/labs/bible-section-sankeys/',
    license: 'CC BY (Creative Commons Attribution)',
    credit: 'OpenBible.info',
    sizeBytes: 274432,
    recordCount: 12648,
    format: 'ebapp',
    ebappId: 'sankey-secoes',
    sha256: '8d38bcb4123a6ea4169eb4b6fbccc448a51319939710d8e3d1314596ad107cf6'
  },
  {
    id: 'pericopes-pt',
    title: 'Perícopes traduzidas (BSB + UST + Clássicas PT)',
    description: 'Banco de períopes: 3.086 títulos da BSB (domínio público) e 100 da UST (CC BY-SA 4.0) traduzidos para pt-BR no padrão ARC/contexto bíblico, mais 194 Perícopes Clássicas em português, com início/fim de seção, título original e referências paralelas. Aparece no Sankey de Seções (seletor de fontes) e nos títulos de seção do leitor. Módulo de Aplicações (.ebapp). SHA-256: 129b00076ea1bcb14f5ac981fe7fa9d12017e60a58c2dfaeeffecc17ebee553a',
    sourceUrl: 'https://ebible.org/engbsb/',
    license: 'Domínio público (BSB); CC BY-SA 4.0 (UST)',
    credit: 'Berean Standard Bible; unfoldingWord; Go Bible (tradução)',
    sizeBytes: 299008,
    recordCount: 3380,
    format: 'ebapp',
    ebappId: 'pericopes-pt',
    sha256: '129b00076ea1bcb14f5ac981fe7fa9d12017e60a58c2dfaeeffecc17ebee553a'
  },
  {
    id: 'fundacao-semantica',
    title: 'Fundação Semântica (índice LSA da ARC)',
    description: 'Índice semântico offline da ARC: 31.105 versículos, vocabulário de 13.987 radicais, 160 dimensões LSA (TF-IDF + SVD), vetores quantizados. Alimenta Estúdio Visual → Sentido e Citação (busca por sentido e identificação de citação) e o Grafo de Conhecimento. Proximidade é modelo/inferência com prova visível, nunca fato; citação exibida é o texto exato da ARC. Módulo de Aplicações (.ebapp). SHA-256: a4c7250ad3df88139581fffe8cce6d4b77c7f9b8d5adfb575db2770aef91fb87',
    sourceUrl: '',
    license: 'Texto da ARC do arquivo do usuário; índice gerado localmente',
    credit: 'Go Bible (índice local sobre a ARC)',
    sizeBytes: 14225408,
    recordCount: 31105,
    format: 'ebapp',
    ebappId: 'fundacao-semantica',
    sha256: 'a4c7250ad3df88139581fffe8cce6d4b77c7f9b8d5adfb575db2770aef91fb87'
  }
]);

export function getDataPackageById(id) {
  return DATA_PACKAGES_CATALOG.find((pkg) => pkg.id === id) || null;
}

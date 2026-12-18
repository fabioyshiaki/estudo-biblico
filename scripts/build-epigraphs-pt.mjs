// Leveza (18/12/2026): dado de recurso vira modulo de Aplicacoes (.ebapp)
// no tablet, nao embutido no APK. Este script so gera dados quando chamado
// de proposito para montar o modulo: EBAPP_MODULES=1 node scripts/build-epigraphs-pt.mjs
if (process.env.EBAPP_MODULES !== '1') {
  console.log('[leveza] Geracao embutida desativada; use EBAPP_MODULES=1 para gerar o modulo .ebapp.');
  process.exit(0);
}

/**
 * Gerador offline de múltiplos bancos de epígrafes bíblicas em Português (`www/data/epigraphs-pt.json`).
 * - Inclui sempre o banco "Perícopes Clássicas PT-BR (73 livros)" (100% em português e offline,
 *   incluindo os 7 deuterocanônicos e Daniel 13–14).
 * - Tenta baixar e traduzir bancos abertos de títulos de perícopes (ex.: Berean Standard Bible
 *   `bsb_tables.tsv` em domínio público) dentro de um limite seguro de tempo no CI.
 * - Preserva fontes traduzidas anteriormente em `www/data/epigraphs-pt.json` se já existirem.
 */

import fs from 'node:fs';
import path from 'node:path';

const OUT_FILE = path.resolve(process.cwd(), 'www/data/epigraphs-pt.json');
const TRANSLATE_TIME_BUDGET_MS = 120000; // 2 minutos máximos para tradução no GitHub Actions

const USFM_TO_BOOK_ID = new Map([
  ['GEN', 1], ['EXO', 2], ['LEV', 3], ['NUM', 4], ['DEU', 5],
  ['JOS', 6], ['JDG', 7], ['RUT', 8], ['1SA', 9], ['2SA', 10],
  ['1KI', 11], ['2KI', 12], ['1CH', 13], ['2CH', 14], ['EZR', 15],
  ['NEH', 16], ['EST', 17], ['JOB', 18], ['PSA', 19], ['PRO', 20],
  ['ECC', 21], ['SNG', 22], ['ISA', 23], ['JER', 24], ['LAM', 25],
  ['EZK', 26], ['DAN', 27], ['HOS', 28], ['JOL', 29], ['AMO', 30],
  ['OBA', 31], ['JON', 32], ['MIC', 33], ['NAM', 34], ['HAB', 35],
  ['ZEP', 36], ['HAG', 37], ['ZEC', 38], ['MAL', 39],
  ['MAT', 40], ['MRK', 41], ['LUK', 42], ['JHN', 43], ['ACT', 44],
  ['ROM', 45], ['1CO', 46], ['2CO', 47], ['GAL', 48], ['EPH', 49],
  ['PHP', 50], ['COL', 51], ['1TH', 52], ['2TH', 53], ['1TI', 54],
  ['2TI', 55], ['TIT', 56], ['PHM', 57], ['HEB', 58], ['JAS', 59],
  ['1PE', 60], ['2PE', 61], ['1JN', 62], ['2JN', 63], ['3JN', 64],
  ['JUD', 65], ['REV', 66]
]);

const ENGLISH_NAME_TO_BOOK_ID = new Map([
  ['genesis', 1], ['exodus', 2], ['leviticus', 3], ['numbers', 4], ['deuteronomy', 5],
  ['joshua', 6], ['judges', 7], ['ruth', 8], ['1 samuel', 9], ['2 samuel', 10],
  ['1 kings', 11], ['2 kings', 12], ['1 chronicles', 13], ['2 chronicles', 14], ['ezra', 15],
  ['nehemiah', 16], ['esther', 17], ['job', 18], ['psalms', 19], ['psalm', 19],
  ['proverbs', 20], ['ecclesiastes', 21], ['song of solomon', 22], ['song of songs', 22],
  ['isaiah', 23], ['jeremiah', 24], ['lamentations', 25], ['ezekiel', 26], ['daniel', 27],
  ['hosea', 28], ['joel', 29], ['amos', 30], ['obadiah', 31], ['jonah', 32],
  ['micah', 33], ['nahum', 34], ['habakkuk', 35], ['zephaniah', 36], ['haggai', 37],
  ['zechariah', 38], ['malachi', 39],
  ['matthew', 40], ['mark', 41], ['luke', 42], ['john', 43], ['acts', 44],
  ['romans', 45], ['1 corinthians', 46], ['2 corinthians', 47], ['galatians', 48], ['ephesians', 49],
  ['philippians', 50], ['colossians', 51], ['1 thessalonians', 52], ['2 thessalonians', 53],
  ['1 timothy', 54], ['2 timothy', 55], ['titus', 56], ['philemon', 57], ['hebrews', 58],
  ['james', 59], ['1 peter', 60], ['2 peter', 61], ['1 john', 62], ['2 john', 63],
  ['3 john', 64], ['jude', 65], ['revelation', 66]
]);

// Banco curado em português (73 livros, incluindo deuterocanônicos e acréscimos de Daniel e Ester)
const CURATED_PT_PERICOPES = [
  // Pentateuco
  [1, 1, 1, 'A Criação do Céu e da Terra'],
  [1, 2, 4, 'O Jardim do Éden e a Criação do Homem e da Mulher'],
  [1, 3, 1, 'A Tentação e a Queda'],
  [1, 4, 1, 'Caim e Abel'],
  [1, 6, 1, 'A Corrupção da Humanidade e a Arca de Noé'],
  [1, 7, 1, 'O Dilúvio'],
  [1, 9, 1, 'A Aliança de Deus com Noé'],
  [1, 11, 1, 'A Torre de Babel'],
  [1, 12, 1, 'O Chamado de Abrão'],
  [1, 15, 1, 'A Aliança de Deus com Abrão'],
  [1, 18, 1, 'Os Três Visitantes em Mambré e a Intercessão por Sodoma'],
  [1, 22, 1, 'A Prova de Abraão e o Sacrifício de Isaque'],
  [1, 28, 10, 'O Sonho de Jacó em Betel'],
  [1, 32, 23, 'A Luta de Jacó junto ao Jaboque'],
  [1, 37, 1, 'José e Seus Irmãos'],
  [1, 45, 1, 'José se Dá a Conhecer a Seus Irmãos'],
  [2, 1, 1, 'A Opressão dos Hebreus no Egito'],
  [2, 2, 1, 'Nascimento e Vocação Inicial de Moisés'],
  [2, 3, 1, 'A Sarça Ardente e a Revelação do Nome Divino'],
  [2, 7, 14, 'As Pragas do Egito'],
  [2, 12, 1, 'A Instituição da Páscoa e a Saída do Egito'],
  [2, 14, 1, 'A Travessia do Mar Vermelho'],
  [2, 15, 1, 'O Cântico de Moisés e de Miriã'],
  [2, 16, 1, 'O Maná e as Codornizes no Deserto'],
  [2, 19, 1, 'Chegada ao Monte Sinai'],
  [2, 20, 1, 'Os Dez Mandamentos'],
  [2, 32, 1, 'O Bezerro de Ouro e a Intercessão de Moisés'],
  [3, 1, 1, 'Leis sobre os Holocaustos'],
  [3, 16, 1, 'O Dia da Expiação (Yom Kippur)'],
  [3, 19, 1, 'O Código de Santidade'],
  [3, 23, 1, 'As Festas Solenes do Senhor'],
  [4, 6, 22, 'A Bênção Sacerdotal'],
  [4, 13, 1, 'Os Doze Espias Enviados a Canaã'],
  [4, 21, 4, 'A Serpente de Bronze'],
  [4, 22, 1, 'Balaão e a Jumenta'],
  [5, 5, 1, 'Renovação dos Dez Mandamentos'],
  [5, 6, 4, 'O Shemá: O Grande Mandamento do Amor a Deus'],
  [5, 28, 1, 'Bênçãos da Obediência e Maldições da Desobediência'],
  [5, 34, 1, 'A Morte de Moisés no Monte Nebo'],
  // Históricos + Deuterocanônicos Históricos
  [6, 1, 1, 'O Senhor Encoraja Josué'],
  [6, 3, 1, 'A Travessia do Rio Jordão'],
  [6, 6, 1, 'A Queda das Muralhas de Jericó'],
  [6, 24, 1, 'A Assembleia de Siquém e a Renovação da Aliança'],
  [7, 4, 1, 'Débora e Baraque'],
  [7, 6, 1, 'O Chamado de Gideão'],
  [7, 13, 1, 'Nascimento e História de Sansão'],
  [8, 1, 1, 'Noemi e Rute Retornam a Belém'],
  [8, 4, 1, 'O Resgate de Rute por Boaz'],
  [9, 1, 1, 'A Oração de Ana e o Nascimento de Samuel'],
  [9, 3, 1, 'O Chamado de Samuel'],
  [9, 16, 1, 'Samuel Unge Davi como Rei'],
  [9, 17, 1, 'Davi e Golias'],
  [10, 7, 1, 'A Aliança do Senhor com a Casa de Davi'],
  [10, 11, 1, 'Davi, Bate-Seba e a Repreensão do Profeta Natã'],
  [11, 3, 1, 'O Pedido de Sabedoria de Salomão'],
  [11, 8, 1, 'A Dedicação do Templo de Jerusalém'],
  [11, 18, 1, 'Elias e os Profetas de Baal no Monte Carmelo'],
  [11, 19, 1, 'Elias no Monte Horebe'],
  [12, 2, 1, 'Elias É Arrebatado e Eliseu Recebe o Manto'],
  [12, 5, 1, 'A Cura de Naamã, o Sírio'],
  [12, 22, 1, 'O Rei Josias e a Descoberta do Livro da Lei'],
  [12, 25, 1, 'A Queda de Jerusalém e o Exílio na Babilônia'],
  [13, 16, 1, 'A Arca da Aliança É Trazida para Jerusalém'],
  [14, 7, 1, 'A Glória do Senhor Enche o Templo'],
  [15, 1, 1, 'O Decreto de Ciro e o Retorno do Exílio'],
  [15, 7, 1, 'A Missão de Esdras em Jerusalém'],
  [16, 1, 1, 'A Oração de Neemias pelos Muros de Jerusalém'],
  [16, 8, 1, 'A Leitura Pública da Lei por Esdras'],
  [67, 1, 1, 'A Piedade e o Cativeiro de Tobit'],
  [67, 3, 1, 'As Orações de Tobit e de Sara'],
  [67, 5, 1, 'O Arcanjo Rafael Acompanha Tobias'],
  [67, 12, 1, 'Rafael Revela Sua Identidade'],
  [67, 13, 1, 'Cântico de Louvor de Tobit'],
  [68, 1, 1, 'A Campanha de Holofernes contra Israel'],
  [68, 8, 1, 'Apresentação de Judite e Sua Oração'],
  [68, 13, 1, 'Judite Liberta Betúlia'],
  [68, 16, 1, 'Cântico de Vitória de Judite'],
  [17, 1, 1, 'O Banquete do Rei Assuero'],
  [17, 4, 1, 'Mardoqueu Pede a Intercessão de Ester'],
  [17, 7, 1, 'O Banquete de Ester e a Queda de Hamã'],
  [17, 10, 4, 'Interpretação do Sonho de Mardoqueu (Acréscimo Grego)'],
  [17, 11, 1, 'O Sonho de Mardoqueu (Acréscimo Grego)'],
  [17, 13, 1, 'O Decreto contra os Judeus e a Oração de Mardoqueu'],
  [17, 14, 1, 'A Oração da Rainha Ester'],
  [17, 15, 1, 'Ester Apresenta-se diante do Rei'],
  [72, 1, 1, 'Alexandre Magno e a Perseguição de Antíoco Epífanes'],
  [72, 2, 1, 'O Zelo de Matatias e de Seus Filhos'],
  [72, 3, 1, 'As Vitórias de Judas Macabeu'],
  [72, 4, 36, 'Purificação e Dedicação do Templo (Hanucá)'],
  [73, 1, 1, 'Cartas aos Judeus do Egito'],
  [73, 7, 1, 'O Martírio dos Sete Irmãos e de Sua Mãe'],
  [73, 12, 38, 'A Oração pelos Mortos após a Batalha'],
  // Poéticos e Sapienciais
  [18, 1, 1, 'A Integridade e as Provações de Jó'],
  [18, 38, 1, 'O Senhor Responde a Jó do Meio da Tempestade'],
  [18, 42, 1, 'Restauração de Jó'],
  [19, 1, 1, 'Os Dois Caminhos: O Justo e o Ímpio'],
  [19, 23, 1, 'O Senhor É o Meu Pastor'],
  [19, 51, 1, 'Oração de Arrependimento (Miserere)'],
  [19, 91, 1, 'Sob a Proteção do Altíssimo'],
  [19, 119, 1, 'Louvor à Lei do Senhor'],
  [19, 139, 1, 'A Onisciência e a Onipresença de Deus'],
  [19, 150, 1, 'Grande Convite ao Louvor'],
  [20, 1, 1, 'O Temor do Senhor É o Princípio da Sabedoria'],
  [20, 8, 1, 'O Elogio da Sabedoria'],
  [20, 31, 10, 'O Poema da Mulher Virtuosa'],
  [21, 1, 1, 'Vaidade das Vaidades'],
  [21, 3, 1, 'Há um Tempo para Tudo debaixo do Céu'],
  [22, 1, 1, 'O Cântico dos Cânticos'],
  [22, 8, 6, 'O Amor É Forte como a Morte'],
  [69, 1, 1, 'Convite à Justiça e à Sabedoria'],
  [69, 3, 1, 'O Destino dos Justos nas Mãos de Deus'],
  [69, 7, 1, 'Natureza e Louvor da Sabedoria'],
  [69, 9, 1, 'Oração de Salomão para Alcançar a Sabedoria'],
  [70, 1, 1, 'Origem Divina da Sabedoria'],
  [70, 2, 1, 'Fidelidade a Deus na Provação'],
  [70, 24, 1, 'Elogio da Sabedoria em Israel'],
  [70, 44, 1, 'Elogio dos Antepassados'],
  // Profetas + Baruque + Daniel 3/13/14
  [23, 1, 1, 'O Processo do Senhor contra Judá'],
  [23, 6, 1, 'A Visão do Trono e a Vocação de Isaías'],
  [23, 7, 10, 'O Sinal do Emanuel'],
  [23, 9, 1, 'O Nascimento do Príncipe da Paz'],
  [23, 40, 1, 'Consolai o Meu Povo'],
  [23, 52, 13, 'O Quarto Cântico do Servo Sofredor'],
  [23, 61, 1, 'A Boa-Nova da Libertação'],
  [24, 1, 1, 'A Vocação do Profeta Jeremias'],
  [24, 31, 31, 'A Promessa da Nova Aliança'],
  [25, 1, 1, 'Lamento pela Destruição de Jerusalém'],
  [25, 3, 22, 'As Misericórdias do Senhor se Renovam Cada Manhã'],
  [71, 1, 1, 'Introdução e Confissão dos Exilados na Babilônia'],
  [71, 3, 9, 'Poema em Louvor da Sabedoria'],
  [71, 6, 1, 'Carta de Jeremias contra os Ídolos'],
  [26, 1, 1, 'A Visão da Glória de Deus junto ao Rio Quebar'],
  [26, 34, 1, 'Os Maus Pastores e o Bom Pastor'],
  [26, 37, 1, 'A Visão do Vale de Ossos Secos'],
  [27, 1, 1, 'Daniel e Seus Companheiros na Corte da Babilônia'],
  [27, 2, 1, 'O Sonho de Nabucodonosor: A Estátua de Quatro Metais'],
  [27, 3, 1, 'A Fornalha Ardente'],
  [27, 3, 24, 'Oração de Azarias na Fornalha (Deuterocanônico)'],
  [27, 3, 51, 'Cântico dos Três Jovens na Fornalha (Deuterocanônico)'],
  [27, 6, 1, 'Daniel na Cova dos Leões'],
  [27, 7, 1, 'Visão dos Quatro Animais e do Filho do Homem'],
  [27, 9, 20, 'A Profecia das Setenta Semanas'],
  [27, 13, 1, 'A História de Susana e dos Anciãos (Deuterocanônico)'],
  [27, 14, 1, 'Daniel, o Ídolo Bel e o Dragão (Deuterocanônico)'],
  [28, 1, 1, 'O Casamento Simbólico de Oseias'],
  [29, 2, 28, 'A Promessa do Derramamento do Espírito'],
  [30, 5, 1, 'Chamado à Justiça e ao Direito'],
  [31, 1, 1, 'Oráculo contra Edom'],
  [32, 1, 1, 'A Fuga de Jonas e a Tempestade'],
  [32, 3, 1, 'A Pregação em Nínive e o Arrependimento da Cidade'],
  [33, 5, 2, 'Promessa do Governante Nascido em Belém'],
  [34, 1, 1, 'Oráculo sobre a Queda de Nínive'],
  [35, 2, 4, 'O Justo Viverá pela Sua Fé'],
  [36, 3, 14, 'Cântico de Alegria pelo Resto de Israel'],
  [37, 1, 1, 'Convocação para Reconstruir o Templo'],
  [38, 9, 9, 'A Vinda do Rei Humilde em Sião'],
  [39, 3, 1, 'O Mensageiro da Aliança'],
  // Novo Testamento
  [40, 1, 1, 'Genealogia e Nascimento de Jesus Cristo'],
  [40, 5, 1, 'O Sermão da Montanha e as Bem-Aventuranças'],
  [40, 6, 9, 'A Oração do Pai-Nosso'],
  [40, 13, 1, 'As Parábolas do Reino dos Céus'],
  [40, 26, 1, 'A Última Ceia, o Getsêmani e a Prisão de Jesus'],
  [40, 27, 1, 'A Paixão e a Crucificação de Jesus'],
  [40, 28, 1, 'A Ressurreição e a Grande Comissão'],
  [41, 1, 1, 'Pregação de João Batista e Início do Ministério de Jesus'],
  [41, 9, 2, 'A Transfiguração de Jesus'],
  [41, 16, 1, 'A Ressurreição de Jesus'],
  [42, 1, 26, 'A Anunciação do Anjo Gabriel a Maria'],
  [42, 1, 46, 'O Cântico de Maria (Magnificat)'],
  [42, 2, 1, 'O Nascimento de Jesus em Belém'],
  [42, 10, 25, 'A Parábola do Bom Samaritano'],
  [42, 15, 11, 'A Parábola do Filho Pródigo'],
  [42, 24, 13, 'Os Discípulos no Caminho de Emaús'],
  [43, 1, 1, 'O Prólogo: O Verbo se Fez Carne'],
  [43, 3, 1, 'O Encontro de Jesus com Nicodemos'],
  [43, 4, 1, 'Jesus e a Mulher Samaritana'],
  [43, 6, 22, 'O Discurso do Pão da Vida'],
  [43, 10, 1, 'Jesus, o Bom Pastor'],
  [43, 11, 1, 'A Ressurreição de Lázaro'],
  [43, 13, 1, 'Jesus Lava os Pés dos Discípulos'],
  [43, 17, 1, 'A Oração Sacerdotal de Jesus'],
  [43, 20, 1, 'A Ressurreição de Jesus e a Aparição a Maria Madalena'],
  [44, 1, 1, 'A Ascensão de Jesus'],
  [44, 2, 1, 'A Descida do Espírito Santo em Pentecostes'],
  [44, 9, 1, 'A Conversão de Saulo no Caminho de Damasco'],
  [44, 15, 1, 'O Concílio de Jerusalém'],
  [44, 17, 16, 'O Discurso de Paulo no Areópago em Atenas'],
  [45, 1, 16, 'O Evangelho É Poder de Deus para a Salvação'],
  [45, 3, 21, 'A Justificação pela Fé'],
  [45, 8, 1, 'A Vida no Espírito'],
  [45, 12, 1, 'Exortação à Vida Cristã e ao Amor Fraterno'],
  [46, 1, 18, 'Cristo, Poder e Sabedoria de Deus'],
  [46, 13, 1, 'O Hino ao Amor'],
  [46, 15, 1, 'A Ressurreição de Cristo e dos Mortos'],
  [47, 5, 11, 'O Ministério da Reconciliação'],
  [48, 5, 16, 'O Fruto do Espírito e a Liberdade Cristã'],
  [49, 1, 3, 'Hino às Bênçãos Espirituais em Cristo'],
  [49, 6, 10, 'A Armadura de Deus'],
  [50, 2, 5, 'O Hino Cristológico da Humildade de Cristo'],
  [51, 1, 15, 'A Supremacia de Cristo na Criação e na Igreja'],
  [52, 4, 13, 'A Vinda do Senhor e a Esperança da Ressurreição'],
  [53, 2, 1, 'Sinais antes do Dia do Senhor'],
  [54, 3, 1, 'Qualificações dos Bispos e Diáconos'],
  [55, 3, 14, 'A Inspiração das Escrituras'],
  [56, 2, 1, 'O Ensino da Sã Doutrina'],
  [57, 1, 1, 'Intercessão de Paulo por Onésimo'],
  [58, 1, 1, 'Deus Falou Definitivamente pelo Filho'],
  [58, 11, 1, 'A Galeria dos Heróis da Fé'],
  [59, 2, 14, 'A Fé e as Obras'],
  [60, 2, 4, 'Pedras Vivas e Sacerdócio Real'],
  [61, 1, 16, 'A Palavra Profética Mais Firme'],
  [62, 4, 7, 'Deus É Amor'],
  [63, 1, 1, 'Andar na Verdade e no Amor'],
  [64, 1, 1, 'Elogio à Hospitalidade de Gaio'],
  [65, 1, 1, 'Exortação a Batalhar pela Fé'],
  [66, 1, 1, 'Prólogo e Visão do Filho do Homem'],
  [66, 2, 1, 'As Cartas às Sete Igrejas da Ásia'],
  [66, 4, 1, 'A Liturgia Celeste diante do Trono'],
  [66, 12, 1, 'A Mulher e o Dragão'],
  [66, 21, 1, 'Novo Céu, Nova Terra e a Nova Jerusalém'],
  [66, 22, 1, 'O Rio da Água da Vida e o Epílogo']
];

const BIBLICAL_PHRASE_PT = new Map([
  ['the creation', 'A Criação'],
  ['the fall', 'A Queda'],
  ['cain and abel', 'Caim e Abel'],
  ['the flood', 'O Dilúvio'],
  ['the tower of babel', 'A Torre de Babel'],
  ['the call of abram', 'O Chamado de Abrão'],
  ['the ten commandments', 'Os Dez Mandamentos'],
  ['the golden calf', 'O Bezerro de Ouro'],
  ['the lord is my shepherd', 'O Senhor É o Meu Pastor'],
  ['the birth of jesus', 'O Nascimento de Jesus'],
  ['the beatitudes', 'As Bem-Aventuranças'],
  ['the lord\'s prayer', 'A Oração do Senhor'],
  ['the sermon on the mount', 'O Sermão da Montanha'],
  ['the parable of the sower', 'A Parábola do Semeador'],
  ['the transfiguration', 'A Transfiguração'],
  ['the last supper', 'A Última Ceia'],
  ['the crucifixion', 'A Crucificação'],
  ['the resurrection', 'A Ressurreição'],
  ['the great commission', 'A Grande Comissão'],
  ['the coming of the holy spirit', 'A Vinda do Espírito Santo'],
  ['new heaven and new earth', 'Novo Céu e Nova Terra'],
  ['the new jerusalem', 'A Nova Jerusalém']
]);

function addEntry(entries, bookId, chapter, verse, title) {
  const clean = String(title || '').replace(/\s+/g, ' ').trim();
  if (!clean || bookId <= 0 || chapter <= 0 || verse <= 0) return false;
  const bKey = String(bookId);
  const cKey = String(chapter);
  const vKey = String(verse);
  if (!entries[bKey]) entries[bKey] = {};
  if (!entries[bKey][cKey]) entries[bKey][cKey] = {};
  if (!entries[bKey][cKey][vKey]) {
    entries[bKey][cKey][vKey] = [clean];
    return true;
  }
  if (!entries[bKey][cKey][vKey].includes(clean)) {
    entries[bKey][cKey][vKey].push(clean);
    return true;
  }
  return false;
}

function countEntries(entries) {
  let n = 0;
  for (const chMap of Object.values(entries || {})) {
    for (const vMap of Object.values(chMap || {})) {
      for (const arr of Object.values(vMap || {})) {
        n += Array.isArray(arr) ? arr.length : 1;
      }
    }
  }
  return n;
}

function buildCuratedPortugueseSource() {
  const entries = {};
  for (const [b, c, v, title] of CURATED_PT_PERICOPES) {
    addEntry(entries, b, c, v, title);
  }
  return {
    id: 'pericopes_classicas_pt',
    label: 'Perícopes Clássicas (PT-BR • 73 livros)',
    shortLabel: 'Perícopes PT-BR',
    translated: false,
    count: countEntries(entries),
    entries
  };
}

async function fetchTextWithTimeout(url, timeoutMs = 20000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'estudo-biblico-build/1.0' }
    });
    if (!resp.ok) return null;
    return await resp.text();
  } catch (err) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function translateBatchEnToPt(lines) {
  if (!lines.length) return lines;
  const sep = '\n';
  const payload = lines.join(sep);
  const url =
    'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=pt&dt=t&q=' +
    encodeURIComponent(payload);
  const raw = await fetchTextWithTimeout(url, 12000);
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw);
    const segments = Array.isArray(parsed && parsed[0]) ? parsed[0] : [];
    const joined = segments.map((seg) => (Array.isArray(seg) ? String(seg[0] || '') : '')).join('');
    const out = joined.split(/\r?\n/).map((s) => s.trim());
    if (out.length === lines.length) return out;
  } catch (err) { /* fallback abaixo */ }
  return null;
}

function fixBiblicalPtTerms(str) {
  return String(str || '')
    .replace(/\bSENHOR\b/g, 'Senhor')
    .replace(/\bMoises\b/g, 'Moisés')
    .replace(/\bIsaque\b/g, 'Isaque')
    .replace(/\bSalmos\b/g, 'Salmos')
    .replace(/\s+/g, ' ')
    .trim();
}

async function translateHeadingsMap(rawItems, deadlineMs) {
  const uniqueEn = Array.from(new Set(rawItems.map((it) => it.title)));
  const dict = new Map();
  const pending = [];

  for (const text of uniqueEn) {
    const hit = BIBLICAL_PHRASE_PT.get(text.toLowerCase());
    if (hit) {
      dict.set(text, hit);
    } else {
      pending.push(text);
    }
  }

  let idx = 0;
  let consecutiveFails = 0;

  while (idx < pending.length && Date.now() < deadlineMs && consecutiveFails < 3) {
    const batch = [];
    let charLen = 0;
    while (idx < pending.length && batch.length < 28 && charLen + pending[idx].length < 1300) {
      batch.push(pending[idx]);
      charLen += pending[idx].length + 2;
      idx++;
    }

    const translated = await translateBatchEnToPt(batch);
    if (translated && translated.length === batch.length) {
      consecutiveFails = 0;
      for (let i = 0; i < batch.length; i++) {
        dict.set(batch[i], fixBiblicalPtTerms(translated[i] || batch[i]));
      }
    } else {
      consecutiveFails++;
    }
  }

  const entries = {};
  let translatedCount = 0;
  for (const it of rawItems) {
    const pt = dict.get(it.title);
    if (pt) {
      if (addEntry(entries, it.book, it.chapter, it.verse, pt)) {
        translatedCount++;
      }
    }
  }

  return { entries, translatedCount };
}

function parseRefString(refRaw) {
  const m = /^([1-3]?\s*[A-Za-z][A-Za-z\s]+?)\s+(\d+)[:.](\d+)/.exec(String(refRaw || '').trim());
  if (!m) return null;
  const bookKey = m[1].trim().toLowerCase().replace(/\s+/g, ' ');
  const bookId =
    USFM_TO_BOOK_ID.get(bookKey.toUpperCase()) ||
    ENGLISH_NAME_TO_BOOK_ID.get(bookKey) ||
    0;
  if (!bookId) return null;
  return {
    book: bookId,
    chapter: Number(m[2]) || 0,
    verse: Number(m[3]) || 0
  };
}

async function tryBuildBsbSource(deadlineMs) {
  const urls = [
    'https://raw.githubusercontent.com/BSB-publishing/blb2bsb/main/bsb_tables.tsv',
    'https://raw.githubusercontent.com/scottrbailey/intralinear-bible/main/data/bsb_tables.tsv'
  ];

  let tsv = null;
  for (const url of urls) {
    tsv = await fetchTextWithTimeout(url, 22000);
    if (tsv && tsv.includes('\t')) break;
  }
  if (!tsv) return null;

  const lines = tsv.split(/\r?\n/);
  if (lines.length < 50) return null;

  const header = lines[0].split('\t').map((h) => h.trim().toLowerCase());
  const hdgIdx = header.findIndex((h) => h === 'hdg' || h === 'heading' || h.includes('heading'));
  const verseIdx = header.findIndex((h) => h === 'verse' || h === 'ref' || h === 'bcv');
  if (hdgIdx < 0 || verseIdx < 0) return null;

  const rawItems = [];
  const seenKey = new Set();

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split('\t');
    if (cols.length <= Math.max(hdgIdx, verseIdx)) continue;
    const hdg = String(cols[hdgIdx] || '').replace(/<[^>]*>/g, '').trim();
    if (!hdg || hdg.length < 3 || hdg.length > 140) continue;

    const parsedRef = parseRefString(cols[verseIdx]);
    if (!parsedRef || parsedRef.chapter <= 0 || parsedRef.verse <= 0) continue;

    const dedupeKey = `${parsedRef.book}:${parsedRef.chapter}:${parsedRef.verse}:${hdg}`;
    if (seenKey.has(dedupeKey)) continue;
    seenKey.add(dedupeKey);

    rawItems.push({
      book: parsedRef.book,
      chapter: parsedRef.chapter,
      verse: parsedRef.verse,
      title: hdg
    });
  }

  if (rawItems.length < 50) return null;

  const { entries, translatedCount } = await translateHeadingsMap(rawItems, deadlineMs);
  if (translatedCount < 50) return null;

  return {
    id: 'bsb_pt_traduzida',
    label: 'Berean Standard Bible (Traduzida PT-BR)',
    shortLabel: 'BSB PT-BR',
    translated: true,
    count: countEntries(entries),
    entries
  };
}

function readExistingSources() {
  try {
    if (!fs.existsSync(OUT_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(OUT_FILE, 'utf8'));
    return Array.isArray(parsed && parsed.sources) ? parsed.sources : [];
  } catch (err) {
    return [];
  }
}

async function main() {
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  const deadlineMs = Date.now() + TRANSLATE_TIME_BUDGET_MS;

  const existing = readExistingSources();
  const sources = [];

  // 1. Sempre gera a base curada 100% em Português (73 livros)
  const curated = buildCuratedPortugueseSource();
  sources.push(curated);

  // 2. Reaproveita BSB já traduzida se existir, ou baixa e traduz agora
  const existingBsb = existing.find((s) => s && s.id === 'bsb_pt_traduzida' && countEntries(s.entries) >= 200);
  if (existingBsb) {
    sources.push(existingBsb);
    console.log(`[epigraphs] Mantendo fonte BSB já traduzida (${countEntries(existingBsb.entries)} epígrafes).`);
  } else {
    const bsb = await tryBuildBsbSource(deadlineMs).catch(() => null);
    if (bsb && bsb.count > 0) {
      sources.push(bsb);
      console.log(`[epigraphs] Fonte BSB traduzida: ${bsb.count} epígrafes.`);
    } else {
      console.log('[epigraphs] Fonte externa BSB indisponível neste build; usando base curada PT-BR + Bíblias locais.');
    }
  }

  // 3. Mantém quaisquer outras fontes extras que o usuário tenha adicionado em www/data/epigraphs-pt.json
  for (const prev of existing) {
    if (!prev || !prev.id) continue;
    if (sources.some((s) => s.id === prev.id)) continue;
    if (countEntries(prev.entries) > 0) {
      sources.push(prev);
    }
  }

  const out = {
    version: 1,
    generatedAt: new Date().toISOString(),
    sources
  };

  fs.writeFileSync(OUT_FILE, JSON.stringify(out), 'utf8');
  console.log(
    `[epigraphs] Salvo ${OUT_FILE} com ${sources.length} banco(s): ` +
    sources.map((s) => `${s.id} (${s.count})`).join(', ')
  );
}

main().catch((err) => {
  console.error('[epigraphs] Erro inesperado:', err);
  process.exit(0);
});

// FIM build-epigraphs-pt.mjs

/**
 * Cronologia Paralela (N21, Fase 2 Lote 13, 19/12/2026): Reis de
 * Israel (Norte) × Judá (Sul) × Profetas × Impérios na mesma régua
 * de anos a.C./d.C.
 *
 * Fonte primária da tela: tabela compacta estruturada abaixo (faixas
 * aproximadas, cronologia tipo Thiele/tradicional, margem ± declarada
 * por entrada — nunca data precisa inventada). Enriquecimento quando
 * instalados, sem nunca derrubar a tela:
 *  - EventosTheographic.ebapp: evento do módulo casado com cada marco
 *    (queda de Samaria, queda de Jerusalém etc.), com ano e passagens;
 *  - PessoasTheographic.ebapp: nascimento/morte da pessoa casada pelo
 *    nome (homônimo desambiguado pela sobreposição com a faixa);
 *  - IntroducoesLivros.ebapp: autoria/ano/tema do livro do profeta.
 * Módulo ausente ou vazio degrada declarado em pt-BR (vazio ≠ erro);
 * a tabela continua utilizável sozinha. Sem módulo novo.
 *
 * Selos: Fato = sincronismo bíblico explícito (ex.: Is 1:1 nomeia
 * Uzias, Jotão, Acaz e Ezequias); Modelo = datas absolutas a.C.
 * aproximadas com margem. Anos guardados com sinal (a.C. negativo).
 */
import { loadEbAppJson } from './ebapp.js';
import {
  ensureTheographicEventsLoaded, isEventsDatasetLoaded,
  getEventsDatasetInfo, listEvents, getEventById
} from './events-service.js';
import {
  ensureTheographicPeopleLoaded, isPeopleDbLoaded,
  getPeopleDatasetInfo, getAllDatedPeople
} from './people-service.js';

// Cor com significado, uma por trilha nomeada, bem diferentes entre si
// (critério do Fabio: no máximo um verde e um azul — aqui, um azul e
// nenhum verde nas trilhas; o verde fica só no selo Fato).
export const CHRONOLOGY_TRACKS = Object.freeze([
  { id: 'norte', label: 'Reino do Norte · Israel', short: 'Israel (Norte)', color: '#ee6c00' },
  { id: 'sul', label: 'Reino do Sul · Judá', short: 'Judá (Sul)', color: '#1457d9' },
  { id: 'profetas', label: 'Profetas', short: 'Profetas', color: '#7b2cbf' },
  { id: 'imperios', label: 'Impérios', short: 'Impérios', color: '#d92323' }
]);

export const CHRONOLOGY_PERIODS = Object.freeze([
  { id: 'unida', label: 'Monarquia Unida', start: -1050, end: -925 },
  { id: 'dividido', label: 'Reino Dividido', start: -935, end: -580 },
  { id: 'exilio', label: 'Exílio e Retorno', start: -605, end: -425 },
  { id: 'intertestamentario', label: 'Intertestamentário', start: -435, end: 0 },
  { id: 'nt', label: 'Novo Testamento', start: -10, end: 100 }
]);

export const CHRONOLOGY_MIN_YEAR = -1080;
export const CHRONOLOGY_MAX_YEAR = 100;

// [id, trilha(s), nome, início, fim, margem ±, [[livro,cap,ver]...], nota, extras]
// Início/fim são anos com sinal (a.C. negativo), sempre aproximados.
const RAW = [
  // ---- Monarquia unida (desenhada nas duas trilhas de reis) ----
  ['saul', ['norte', 'sul'], 'Saul', -1050, -1010, 20, [[9, 10, 1], [9, 31, 6]], 'Primeiro rei; faixa tradicional, margem larga.', {}],
  ['davi', ['norte', 'sul'], 'Davi', -1010, -970, 10, [[10, 5, 4], [11, 2, 11]], 'Reinou em Hebrom e depois em Jerusalém (2Sm 5:4-5).', { sync: '2Sm 5:4-5 dá 40 anos de reinado.' }],
  ['salomao', ['norte', 'sul'], 'Salomão', -970, -931, 10, [[11, 11, 42]], 'Templo construído no seu reinado (1Rs 6).', { sync: '1Rs 11:42 dá 40 anos de reinado.' }],
  // ---- Reino do Norte · Israel ----
  ['jeroboao1', 'norte', 'Jeroboão I', -931, -910, 5, [[11, 12, 20]], 'Fundador do reino do Norte após a divisão.', {}],
  ['nadabe', 'norte', 'Nadabe', -910, -909, 3, [[11, 15, 25]], '', {}],
  ['baasa', 'norte', 'Baasa', -909, -886, 5, [[11, 15, 33]], '', {}],
  ['ela', 'norte', 'Elá', -886, -885, 3, [[11, 16, 8]], '', {}],
  ['zinri', 'norte', 'Zinri', -885, -884, 3, [[11, 16, 15]], 'Reinados de sete dias (1Rs 16:15).', {}],
  ['onri', 'norte', 'Onri', -885, -874, 5, [[11, 16, 23]], 'Fundou Samaria como capital (1Rs 16:24).', {}],
  ['acabe', 'norte', 'Acabe', -874, -853, 5, [[11, 16, 29], [11, 22, 34]], 'Contemporâneo de Elias; batalha de Qarqar (853 a.C.) nas inscrições assírias ancora a faixa.', {}],
  ['acazias-n', 'norte', 'Acazias (Norte)', -853, -852, 3, [[11, 22, 51]], '', {}],
  ['jorao-n', 'norte', 'Jorão (Norte)', -852, -841, 5, [[12, 3, 1]], '', {}],
  ['jeu', 'norte', 'Jeú', -841, -814, 5, [[12, 10, 36]], 'Pagou tributo a Salmaneser III (Obelisco Negro).', {}],
  ['jeoacaz-n', 'norte', 'Jeoacaz (Norte)', -814, -798, 5, [[12, 13, 1]], '', {}],
  ['jeoas-n', 'norte', 'Jeoás (Norte)', -798, -782, 5, [[12, 13, 10]], '', {}],
  ['jeroboao2', 'norte', 'Jeroboão II', -793, -753, 5, [[12, 14, 23]], 'Expansão do Norte; começo inclui provável co-regência com Jeoás.', {}],
  ['zacarias-n', 'norte', 'Zacarias (Norte)', -753, -752, 3, [[12, 15, 8]], '', {}],
  ['salum', 'norte', 'Salum', -752, -751, 3, [[12, 15, 13]], 'Um mês de reinado (2Rs 15:13).', {}],
  ['menaem', 'norte', 'Menaém', -752, -742, 5, [[12, 15, 17], [12, 15, 19]], 'Pagou tributo a Tiglate-Pileser III da Assíria.', {}],
  ['pecaias', 'norte', 'Pecaías', -742, -740, 3, [[12, 15, 23]], '', {}],
  ['peca', 'norte', 'Peca', -740, -732, 5, [[12, 15, 27], [12, 15, 29]], 'Tiglate-Pileser III tomou parte do território e deportou moradores (2Rs 15:29).', {}],
  ['oseias-rei', 'norte', 'Oseias (rei)', -732, -722, 3, [[12, 17, 1]], 'Último rei do Norte; vassalo e depois rebelde contra a Assíria.', {}],
  ['queda-samaria', 'norte', 'Queda de Samaria', -722, -721, 1, [[12, 17, 6], [12, 18, 10]], 'Assíria toma Samaria e deporta Israel; fim do reino do Norte.', { kind: 'evento', sync: '2Rs 18:9-10 sincroniza com o 4.º–6.º ano de Ezequias.', match: ['samaria'] }],
  // ---- Reino do Sul · Judá ----
  ['roboao', 'sul', 'Roboão', -931, -913, 5, [[11, 14, 21], [11, 14, 25]], 'Sisaque (Shoshenq I) do Egito invadiu Judá no seu 5.º ano.', {}],
  ['abias', 'sul', 'Abias', -913, -911, 3, [[11, 15, 1]], '', {}],
  ['asa', 'sul', 'Asa', -911, -870, 5, [[11, 15, 9]], '', {}],
  ['josafa', 'sul', 'Josafá', -870, -848, 5, [[11, 22, 41]], 'Aliado de Acabe (1Rs 22).', {}],
  ['jorao-s', 'sul', 'Jorão (Sul)', -848, -841, 5, [[12, 8, 16]], '', {}],
  ['acazias-s', 'sul', 'Acazias (Sul)', -841, -840, 3, [[12, 8, 25]], 'Morto por Jeú (2Rs 9:27).', {}],
  ['atalia', 'sul', 'Atalia', -841, -835, 3, [[12, 11, 3]], 'Rainha-mãe que tomou o trono (2Rs 11).', {}],
  ['joas-s', 'sul', 'Joás (Sul)', -835, -796, 5, [[12, 12, 1]], 'Reparou o Templo (2Rs 12).', {}],
  ['amazias', 'sul', 'Amazias', -796, -767, 5, [[12, 14, 1]], '', {}],
  ['uzias', 'sul', 'Uzias', -790, -739, 5, [[12, 15, 1], [23, 6, 1]], 'Começo inclui co-regência com Amazias; Isaías foi chamado no ano da sua morte (Is 6:1).', { sync: 'Is 1:1 e Is 6:1 ligam Isaías ao fim do reinado de Uzias.' }],
  ['jotao', 'sul', 'Jotão', -750, -732, 5, [[12, 15, 32]], 'Começo inclui co-regência com Uzias.', { sync: 'Is 1:1 nomeia Jotão entre os reis do ministério de Isaías.' }],
  ['acaz', 'sul', 'Acaz', -735, -715, 5, [[12, 16, 1], [23, 7, 1]], 'Pediu socorro à Assíria contra Aram e Israel (2Rs 16; Is 7).', { sync: 'Is 1:1 nomeia Acaz; Is 7 situa o sinal de Emanuel no seu reinado.' }],
  ['ezequias', 'sul', 'Ezequias', -715, -686, 5, [[12, 18, 1], [12, 18, 13], [23, 36, 1]], 'Senaqueribe da Assíria cercou Jerusalém em c. 701 a.C. (2Rs 18-19; Is 36-37). Há debate sobre co-regência anterior com Acaz.', { sync: 'Is 1:1 nomeia Ezequias; 2Rs 18:9-10 sincroniza Samaria com o seu reinado.' }],
  ['manasses', 'sul', 'Manassés', -697, -642, 5, [[12, 21, 1]], 'Começo inclui co-regência com Ezequias; reinado mais longo de Judá.', {}],
  ['amom', 'sul', 'Amom', -642, -640, 3, [[12, 21, 19]], '', {}],
  ['josias', 'sul', 'Josias', -640, -609, 3, [[12, 22, 1], [12, 23, 29]], 'Reforma e livro da Lei achado (2Rs 22-23); morto por Neco do Egito em Megido.', {}],
  ['jeoacaz-s', 'sul', 'Jeoacaz (Sul)', -609, -608, 2, [[12, 23, 31]], 'Deportado por Neco do Egito.', {}],
  ['jeoiaquim', 'sul', 'Jeoiaquim', -609, -598, 3, [[12, 23, 36], [24, 36, 1]], 'Vassalo primeiro do Egito, depois da Babilônia.', {}],
  ['joaquim', 'sul', 'Joaquim', -598, -597, 2, [[12, 24, 8]], 'Deportado para a Babilônia em 597 a.C.', {}],
  ['zedequias', 'sul', 'Zedequias', -597, -586, 2, [[12, 24, 18]], 'Último rei de Judá; rebelou-se contra a Babilônia.', {}],
  ['queda-jerusalem', 'sul', 'Queda de Jerusalém', -586, -585, 1, [[12, 25, 8], [24, 52, 12]], 'Nabucodonosor destrói Jerusalém e o Templo; exílio.', { kind: 'evento', match: ['jerusalem', 'templo'] }],
  ['zorobabel', 'sul', 'Zorobabel (governador)', -538, -520, 8, [[15, 3, 2], [37, 1, 1]], 'Liderou o retorno e o início da reconstrução do Templo sob a Pérsia.', {}],
  ['neemias', 'sul', 'Neemias (governador)', -445, -433, 5, [[16, 2, 1], [16, 5, 14]], 'Reconstruiu os muros de Jerusalém sob Artaxerxes I.', {}],
  ['judas-macabeu', 'sul', 'Judas Macabeu', -166, -160, 2, [], 'Revolta contra Antíoco IV; dedicação do Templo em 164 a.C. (1Macabeus, deuterocanônico).', { refsNote: '1Macabeus é deuterocanônico; a referência abre se a versão escolhida o tiver.' }],
  ['jonatas-macabeu', 'sul', 'Jônatas Macabeu', -160, -143, 3, [], 'Líder asmoneu (1Macabeus, deuterocanônico).', {}],
  ['simao-macabeu', 'sul', 'Simão Macabeu', -143, -134, 3, [], 'Sumo sacerdote e etnarca (1Macabeus, deuterocanônico).', {}],
  ['joao-hircano', 'sul', 'João Hircano I', -134, -104, 3, [[43, 4, 20]], 'Expansão asmoneia; destruiu o templo samaritano do monte Gerizim.', {}],
  ['alexandre-janeu', 'sul', 'Alexandre Janeu', -103, -76, 3, [[42, 11, 37]], 'Rei asmoneu; conflito com os fariseus.', {}],
  ['salome-alexandra', 'sul', 'Salomé Alexandra', -76, -67, 3, [], 'Rainha asmoneia.', {}],
  ['herodes-grande', 'sul', 'Herodes, o Grande', -37, -4, 1, [[40, 2, 1], [42, 1, 5]], 'Rei cliente de Roma; ampliou o Templo; nascimento de Jesus no fim do seu reinado (Mt 2).', { sync: 'Mt 2:1 e Lc 1:5 situam o nascimento de Jesus/João nos dias de Herodes.' }],
  ['arquelau', 'sul', 'Arquelau', -4, 6, 1, [[40, 2, 22]], 'Etnarca da Judeia, deposto por Roma em 6 d.C.', {}],
  ['herodes-antipas', 'sul', 'Herodes Antipas', -4, 39, 1, [[41, 6, 14], [42, 23, 7]], 'Tetrarca da Galileia; mandou matar João Batista.', {}],
  ['agripa1', 'sul', 'Agripa I', 41, 44, 1, [[44, 12, 1], [44, 12, 23]], 'Rei cliente; perseguiu a igreja (At 12).', {}],
  ['agripa2', 'sul', 'Agripa II', 50, 93, 5, [[44, 25, 13], [44, 26, 1]], 'Ouviu Paulo em Cesareia (At 25-26).', {}],
  // ---- Profetas (ministério aproximado) ----
  ['samuel', 'profetas', 'Samuel', -1070, -1010, 20, [[9, 3, 20], [9, 16, 13]], 'Profeta e juiz; ungiu Saul e Davi.', {}],
  ['nata', 'profetas', 'Natã', -1010, -970, 15, [[10, 7, 2], [10, 12, 7]], 'Profeta na corte de Davi.', {}],
  ['aias', 'profetas', 'Aías', -945, -910, 15, [[11, 11, 29]], 'Anunciou a divisão do reino a Jeroboão (1Rs 11).', {}],
  ['elias', 'profetas', 'Elias', -870, -850, 8, [[11, 17, 1], [11, 18, 21]], 'Confronto no Carmelo sob Acabe (1Rs 18).', {}],
  ['eliseu', 'profetas', 'Eliseu', -850, -800, 8, [[12, 2, 9], [12, 13, 14]], 'Sucessor de Elias; atuou sob vários reis do Norte.', {}],
  ['jonas', 'profetas', 'Jonas', -790, -760, 15, [[32, 1, 1], [12, 14, 25]], 'Profeta sob Jeroboão II (2Rs 14:25); livro de Jonas narra a missão a Nínive.', { book: 32 }],
  ['amos', 'profetas', 'Amós', -760, -750, 8, [[30, 1, 1]], 'Pastor de Tecoa profetizando ao Norte sob Jeroboão II e Uzias.', { book: 30, sync: 'Am 1:1 sincroniza com Uzias (Judá) e Jeroboão II (Israel).' }],
  ['oseias-profeta', 'profetas', 'Oseias (profeta)', -750, -725, 8, [[28, 1, 1]], 'Profeta ao Norte nos seus últimos reis.', { book: 28, sync: 'Os 1:1 nomeia Uzias, Jotão, Acaz, Ezequias e Jeroboão II.' }],
  ['isaias', 'profetas', 'Isaías', -740, -681, 8, [[23, 1, 1], [23, 6, 1], [23, 36, 1]], 'Ministério em Jerusalém da morte de Uzias ao cerco de Senaqueribe e além.', { book: 23, sync: 'Is 1:1: “nos dias de Uzias, Jotão, Acaz e Ezequias, reis de Judá” — sincronismo explícito.' }],
  ['miqueias', 'profetas', 'Miqueias', -735, -700, 8, [[33, 1, 1]], 'Contemporâneo de Isaías em Judá.', { book: 33, sync: 'Mq 1:1 nomeia Jotão, Acaz e Ezequias.' }],
  ['naum', 'profetas', 'Naum', -650, -630, 15, [[34, 1, 1]], 'Oráculo contra Nínive, que caiu em 612 a.C.', { book: 34 }],
  ['sofonias', 'profetas', 'Sofonias', -640, -630, 8, [[36, 1, 1]], 'Sob Josias, antes ou no início da reforma.', { book: 36, sync: 'Sf 1:1 situa Sofonias nos dias de Josias.' }],
  ['jeremias', 'profetas', 'Jeremias', -627, -586, 3, [[24, 1, 2], [24, 39, 1]], 'Do 13.º ano de Josias à queda de Jerusalém.', { book: 24, sync: 'Jr 1:2-3 dá o arco Josias → Zedequias/queda de Jerusalém.' }],
  ['habacuque', 'profetas', 'Habacuque', -609, -598, 8, [[35, 1, 1], [35, 1, 6]], 'Viu a ascensão dos caldeus (babilônios).', { book: 35 }],
  ['daniel', 'profetas', 'Daniel', -605, -536, 8, [[27, 1, 1], [27, 10, 1]], 'Deportado jovem; serviu na Babilônia e sob Ciro da Pérsia.', { book: 27, sync: 'Dn 1:1 e Dn 10:1 marcam o arco Jeoiaquim → Ciro.' }],
  ['ezequiel', 'profetas', 'Ezequiel', -593, -571, 3, [[26, 1, 2], [26, 29, 17]], 'Profeta entre os exilados na Babilônia.', { book: 26 }],
  ['obadias', 'profetas', 'Obadias', -586, -550, 20, [[31, 1, 1]], 'Oráculo contra Edom; data debatida, faixa larga declarada.', { book: 31 }],
  ['ageu', 'profetas', 'Ageu', -520, -519, 2, [[37, 1, 1]], 'Chamou à reconstrução do Templo no 2.º ano de Dario I.', { book: 37, sync: 'Ag 1:1 data pelo 2.º ano de Dario, com Zorobabel governador.' }],
  ['zacarias-profeta', 'profetas', 'Zacarias (profeta)', -520, -518, 5, [[38, 1, 1]], 'Contemporâneo de Ageu no retorno.', { book: 38, sync: 'Zc 1:1 data pelo 2.º ano de Dario.' }],
  ['malaquias', 'profetas', 'Malaquias', -460, -430, 15, [[39, 1, 1]], 'Último profeta do AT; época de Neemias ou pouco antes.', { book: 39 }],
  ['joel', 'profetas', 'Joel (data debatida)', -500, -400, 100, [[29, 1, 1]], 'Data muito debatida (de c. 830 a pós-exílica); faixa larga de propósito, não usar para sincronismo fino.', { book: 29 }],
  ['joao-batista', 'profetas', 'João Batista', 27, 30, 2, [[42, 3, 1], [41, 6, 27]], 'Pregou no deserto sob Tibério, Pilatos e Antipas.', { sync: 'Lc 3:1-2 sincroniza com Tibério, Pilatos, Antipas e os sumos sacerdotes.' }],
  ['jesus-ministerio', 'profetas', 'Ministério de Jesus', 27, 30, 2, [[42, 3, 23], [43, 19, 14]], 'Ministério público até a crucificação sob Pilatos; ano exato debatido (30 ou 33 d.C.).', {}],
  ['paulo', 'profetas', 'Paulo (missões)', 35, 65, 5, [[44, 9, 3], [44, 28, 30]], 'Conversão, viagens missionárias e prisão em Roma.', {}],
  // ---- Impérios (domínio/influência sobre Israel e Judá, não a
  // existência inteira da civilização) ----
  ['egito', 'imperios', 'Egito', -1050, -900, 30, [[11, 14, 25]], 'Potência vizinha; Sisaque invadiu Judá c. 926 a.C. Volta a intervir com Neco em 609 a.C.', {}],
  ['assiria', 'imperios', 'Assíria', -900, -612, 15, [[12, 17, 6], [23, 10, 5]], 'Império neoassírio: destruiu o Norte (722) e cercou Jerusalém (701); Nínive caiu em 612 a.C.', {}],
  ['babilonia', 'imperios', 'Babilônia', -612, -539, 5, [[12, 25, 8], [27, 1, 1]], 'Império neobabilônico: deportações de 597 e 586 a.C.; caiu para Ciro em 539 a.C.', {}],
  ['persia', 'imperios', 'Pérsia', -539, -331, 3, [[15, 1, 1], [27, 10, 1]], 'Ciro libertou os exilados (Ed 1); domínio persa até Alexandre.', { sync: 'Ed 1:1 data o edito pelo 1.º ano de Ciro.' }],
  ['grecia', 'imperios', 'Grécia (Alexandre e sucessores)', -331, -63, 3, [[27, 8, 21]], 'Alexandre, depois ptolomeus (Egito) e selêucidas (Síria) disputando a Judeia; Antíoco IV profanou o Templo em 167 a.C.', {}],
  ['roma', 'imperios', 'Roma', -63, 100, 2, [[42, 2, 1], [44, 25, 11]], 'Pompeu tomou Jerusalém em 63 a.C.; Templo destruído em 70 d.C.', {}],
  // ---- Marcos (eventos) nas trilhas dos reis ----
  ['divisao', 'norte', 'Divisão do reino', -931, -930, 5, [[11, 12, 16]], 'Dez tribos seguem Jeroboão; Judá e Benjamim ficam com Roboão.', { kind: 'evento', match: ['divisao', 'reino dividido'] }],
  ['cerco-senaqueribe', 'sul', 'Cerco de Senaqueribe', -701, -700, 2, [[12, 18, 13], [23, 36, 1]], 'Assíria cerca Jerusalém sob Ezequias; a cidade não cai.', { kind: 'evento', match: ['senaqueribe'] }],
  ['edito-ciro', 'sul', 'Edito de Ciro', -539, -538, 2, [[15, 1, 1]], 'Ciro da Pérsia autoriza o retorno e a reconstrução do Templo.', { kind: 'evento', sync: 'Ed 1:1 data pelo 1.º ano de Ciro.', match: ['ciro'] }],
  ['templo-reconstruido', 'sul', 'Templo reconstruído', -516, -515, 3, [[15, 6, 15]], 'Segundo Templo dedicado sob Dario I (Ed 6).', { kind: 'evento', match: ['templo'] }],
  ['profanacao-antioco', 'sul', 'Profanação por Antíoco IV', -167, -166, 1, [[27, 11, 31]], 'Antíoco IV profana o Templo; começa a revolta macabeia.', { kind: 'evento', match: ['antioco'] }],
  ['dedicacao-templo', 'sul', 'Dedicação do Templo', -164, -163, 1, [[43, 10, 22]], 'Templo purificado e rededicado (origem de Hanucá; Jo 10:22 menciona a festa).', { kind: 'evento', match: ['dedicacao'] }],
  ['roma-jerusalem', 'sul', 'Roma toma Jerusalém', -63, -62, 1, [[42, 2, 1]], 'Pompeu entra em Jerusalém; a Judeia vira cliente de Roma.', { kind: 'evento', match: ['pompeu', 'roma'] }],
  ['destruicao-templo', 'sul', 'Destruição do Templo', 70, 71, 1, [[42, 21, 20], [40, 24, 2]], 'Roma destrói Jerusalém e o Templo (70 d.C.).', { kind: 'evento', match: ['templo', 'jerusalem'] }]
];

function normalizeAscii(str) {
  return String(str || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().trim();
}

function stripQualifier(str) {
  return normalizeAscii(str).replace(/\s*\([^)]*\)\s*$/, '').replace(/\s+\d+$/, '').trim();
}

export function formatChronologyYear(year) {
  const y = Math.trunc(Number(year));
  if (!Number.isFinite(y) || y === 0) return '—';
  return y < 0 ? `${-y} a.C.` : `${y} d.C.`;
}

export function formatChronologyRange(entry) {
  if (!entry) return '';
  const start = formatChronologyYear(entry.start);
  const end = formatChronologyYear(entry.end);
  const range = entry.start === entry.end || entry.end - entry.start <= 1
    ? `c. ${start}` : `c. ${start} – ${end}`;
  return entry.margin ? `${range} (±${entry.margin} anos)` : range;
}

function hydrateTable() {
  return RAW.map(([id, track, name, start, end, margin, refs, note, extra]) => ({
    id,
    tracks: Array.isArray(track) ? track.slice() : [track],
    name,
    start,
    end: Math.max(end, start + 1),
    displayEnd: end,
    margin: margin || 0,
    refs: (refs || []).map(([book, chapter, verse]) => ({ book, chapter, verse })),
    note: note || '',
    kind: (extra && extra.kind) || 'faixa',
    sync: (extra && extra.sync) || '',
    book: (extra && extra.book) || 0,
    refsNote: (extra && extra.refsNote) || '',
    match: (extra && extra.match) || [],
    moduleEvent: null,
    modulePerson: null,
    bookIntro: null
  })).sort((a, b) => (a.start - b.start) || a.name.localeCompare(b.name, 'pt'));
}

export function chronologyOverlaps(a, b) {
  return a && b && a.start < b.end && b.start < a.end;
}

/** Contemporâneos por trilha (sem a própria entrada), em ordem de início. */
export function chronologyContemporaries(entry, entries) {
  const byTrack = {};
  for (const track of CHRONOLOGY_TRACKS) byTrack[track.id] = [];
  if (!entry) return byTrack;
  for (const other of entries || []) {
    if (!other || other.id === entry.id) continue;
    if (!chronologyOverlaps(entry, other)) continue;
    for (const trackId of other.tracks) {
      if (byTrack[trackId] && !byTrack[trackId].some((e) => e.id === other.id)) {
        byTrack[trackId].push(other);
      }
    }
  }
  for (const trackId of Object.keys(byTrack)) {
    byTrack[trackId].sort((a, b) => (a.start - b.start) || a.name.localeCompare(b.name, 'pt'));
  }
  return byTrack;
}

async function enrichWithEvents(entries, modules, degraded) {
  try {
    const ok = await ensureTheographicEventsLoaded();
    if (!ok || !isEventsDatasetLoaded()) {
      degraded.push('EventosTheographic.ebapp não instalado (ou sem dados aproveitáveis): os marcos ficam só com a tabela estruturada.');
      modules.eventos = { available: false, count: 0, matched: 0 };
      return;
    }
    const info = getEventsDatasetInfo();
    const summaries = await listEvents({ limit: 2000 });
    let matched = 0;
    for (const entry of entries) {
      if (entry.kind !== 'evento' || !entry.match.length) continue;
      const hit = summaries.find((ev) => {
        const hay = normalizeAscii(`${ev.title} ${ev.originalTitle}`);
        return entry.match.some((kw) => hay.includes(kw))
          && ev.startYear !== null
          && Math.abs(ev.startYear - entry.start) <= 60;
      });
      if (!hit) continue;
      const detail = await getEventById(hit.id).catch(() => null);
      entry.moduleEvent = {
        title: hit.title,
        yearLabel: hit.yearLabel,
        startYear: hit.startYear,
        ranges: detail && Array.isArray(detail.ranges) ? detail.ranges.slice(0, 4) : []
      };
      matched += 1;
    }
    modules.eventos = { available: true, count: info.count, matched };
    if (!summaries.length) {
      degraded.push('EventosTheographic.ebapp instalado, mas sem eventos aproveitáveis nesta leitura (vazio não é erro): a tabela estruturada segue valendo.');
    }
  } catch (err) {
    modules.eventos = { available: false, count: 0, matched: 0 };
    degraded.push('Não foi possível ler o EventosTheographic.ebapp agora; a cronologia segue com a tabela estruturada, sem inventar o enriquecimento.');
  }
}

async function enrichWithPeople(entries, modules, degraded) {
  try {
    const ok = await ensureTheographicPeopleLoaded();
    if (!ok || !isPeopleDbLoaded()) {
      degraded.push('PessoasTheographic.ebapp não instalado (ou sem dados aproveitáveis): reinados e ministérios ficam só com a tabela estruturada.');
      modules.pessoas = { available: false, count: 0, matched: 0 };
      return;
    }
    const info = getPeopleDatasetInfo();
    const dated = await getAllDatedPeople();
    const byName = new Map();
    for (const person of dated) {
      const key = stripQualifier(person.name);
      if (!key) continue;
      if (!byName.has(key)) byName.set(key, []);
      byName.get(key).push(person);
    }
    let matched = 0;
    for (const entry of entries) {
      if (entry.kind === 'evento') continue;
      const candidates = byName.get(stripQualifier(entry.name)) || [];
      if (!candidates.length) continue;
      // Homônimo (Jorão, Acazias, Joás...): só casa quem viveu na faixa.
      const overlapping = candidates.filter((p) => {
        const birth = p.birthYear !== null && p.birthYear !== undefined ? p.birthYear : entry.start - 80;
        const death = p.deathYear !== null && p.deathYear !== undefined ? p.deathYear : entry.end + 5;
        return birth < entry.end && entry.start < death;
      });
      const best = (overlapping.length ? overlapping : [])
        .sort((a, b) => (b.verseCount || 0) - (a.verseCount || 0))[0];
      if (!best) continue;
      entry.modulePerson = {
        name: best.name,
        birthYear: best.birthYear,
        deathYear: best.deathYear,
        lifespanLabel: best.lifespanLabel || '',
        verseCount: best.verseCount || 0
      };
      matched += 1;
    }
    modules.pessoas = { available: true, count: info.count, matched };
    if (!dated.length) {
      degraded.push('PessoasTheographic.ebapp instalado, mas sem pessoas datadas aproveitáveis nesta leitura (vazio não é erro): a tabela estruturada segue valendo.');
    }
  } catch (err) {
    modules.pessoas = { available: false, count: 0, matched: 0 };
    degraded.push('Não foi possível ler o PessoasTheographic.ebapp agora; a cronologia segue com a tabela estruturada, sem inventar o enriquecimento.');
  }
}

async function enrichWithIntroductions(entries, modules, degraded) {
  try {
    const data = await loadEbAppJson('introducoes-livros', 'dados');
    const intros = data && typeof data === 'object' ? data : {};
    let matched = 0;
    for (const entry of entries) {
      if (!entry.book) continue;
      const intro = intros[entry.book] || intros[String(entry.book)];
      if (!intro || typeof intro !== 'object') continue;
      entry.bookIntro = {
        author: String(intro.author || '').trim(),
        year: String(intro.year || '').trim(),
        theme: String(intro.theme || '').trim()
      };
      if (entry.bookIntro.author || entry.bookIntro.year || entry.bookIntro.theme) matched += 1;
    }
    modules.introducoes = { available: true, count: Object.keys(intros).length, matched };
    if (!Object.keys(intros).length) {
      degraded.push('IntroducoesLivros.ebapp instalado, mas sem introduções aproveitáveis nesta leitura (vazio não é erro): os profetas ficam só com a tabela estruturada.');
    }
  } catch (err) {
    modules.introducoes = { available: false, count: 0, matched: 0 };
    degraded.push('IntroducoesLivros.ebapp não instalado (ou ilegível): os profetas ficam sem autoria/ano do livro.');
  }
}

/**
 * Carrega a cronologia completa. Nunca rejeita por módulo ausente:
 * devolve a tabela + o que deu para enriquecer + degradações nomeadas.
 */
export async function loadParallelChronology() {
  const entries = hydrateTable();
  const modules = {};
  const degraded = [];
  await Promise.all([
    enrichWithEvents(entries, modules, degraded),
    enrichWithPeople(entries, modules, degraded),
    enrichWithIntroductions(entries, modules, degraded)
  ]);
  return { entries, modules, degraded };
}

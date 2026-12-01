import { store } from '../core/store.js';
import { getBookName } from '../core/canon.js';
import { analyzeBibleTextScope } from '../formats/analytics-service.js';
import {
  ensureBiblePlacesLoaded,
  getDatasetLocationsForBook
} from '../formats/map-gazetteer.js';
import { escapeHtml, formatIntBr } from './visual-studio-renderers.js';
import { CANON_CHAPTER_COUNTS } from './visual-studio-arcs.js';

// Metadados resumidos para os 66 livros: [autor, epoca, destinatarios, tema, ato1, ato2, ato3, refCh, refV, refLbl]
const BOOK_BRIEFINGS = {
  1: ['Moisés', 'c. 1446–1406 a.C.', 'Israel no deserto', 'Origens, queda e a aliança com os patriarcas', 'Criação, queda e dilúvio (1–11)', 'Abraão, Isaque e Jacó (12–36)', 'José e a preservação no Egito (37–50)', 1, 1, 'Gn 1:1'],
  2: ['Moisés', 'c. 1446–1406 a.C.', 'Israel no deserto', 'Redenção do Egito, Aliança no Sinai e Tabernáculo', 'Escravidão e libertação (1–18)', 'A Lei e a Aliança no Sinai (19–24)', 'Instruções e construção do Tabernáculo (25–40)', 19, 5, 'Êx 19:5–6'],
  3: ['Moisés', 'c. 1446–1406 a.C.', 'Israel e sacerdotes', 'Santidade prática e acesso a um Deus santo', 'Sacrifícios e sacerdócio (1–10)', 'Pureza ritual e Dia da Expiação (11–16)', 'Código de santidade e festas (17–27)', 19, 2, 'Lv 19:2'],
  4: ['Moisés', 'c. 1446–1406 a.C.', 'Nova geração de Israel', 'Fidelidade de Deus apesar da incredulidade no deserto', 'Preparação no Sinai (1–10)', 'Rebelião e 40 anos no deserto (11–25)', 'Nova geração nas campinas de Moabe (26–36)', 6, 24, 'Nm 6:24–26'],
  5: ['Moisés', 'c. 1406 a.C.', 'Israel às portas de Canaã', 'Renovação da Aliança e amor fiel ao Senhor', 'Revisão da jornada (1–4)', 'Exposição da Lei e do Shemá (5–26)', 'Bênçãos, maldições e despedida (27–34)', 6, 4, 'Dt 6:4–5'],
  6: ['Josué', 'c. 1400–1370 a.C.', 'Israel em Canaã', 'Conquista e repartição da Terra Prometida', 'Entrada e conquista de Canaã (1–12)', 'Divisão da terra às 12 tribos (13–21)', 'Renovação da aliança em Siquém (22–24)', 1, 9, 'Js 1:9'],
  7: ['Samuel (trad.)', 'c. 1050–1000 a.C.', 'Israel na monarquia inicial', 'Ciclo de apostasia, opressão e libertação', 'Raízes da apostasia (1–3)', 'Ciclos dos juízes libertadores (3–16)', 'Caos moral sem rei em Israel (17–21)', 21, 25, 'Jz 21:25'],
  8: ['Samuel (trad.)', 'c. 1010 a.C.', 'Israel', 'Bondade fiel (chesed) e o resgatador messiânico', 'Perda em Moabe e retorno a Belém (1)', 'Encontro com Boaz nos campos (2–3)', 'Resgate e linhagem de Davi (4)', 1, 16, 'Rt 1:16'],
  9: ['Samuel / Natã / Gade', 'c. 930 a.C.', 'Israel', 'Transição dos juízes para a monarquia (Saul e Davi)', 'Ministério de Samuel (1–7)', 'Reinado e queda de Saul (8–15)', 'Ascensão de Davi perseguido (16–31)', 16, 7, '1Sm 16:7'],
  10: ['Natã / Gade', 'c. 930 a.C.', 'Israel', 'Reinado de Davi e a Aliança Davídica eterna', 'Triunfos e Aliança Davídica (1–10)', 'Pecado de Davi e consequências (11–20)', 'Apêndices, cântico e altar (21–24)', 7, 16, '2Sm 7:16'],
  11: ['Jeremias (trad.)', 'c. 560–540 a.C.', 'Exilados na Babilônia', 'Glória de Salomão, divisão do reino e profetas', 'Reinado e Templo de Salomão (1–11)', 'Divisão em Israel e Judá (12–16)', 'Ministério de Elias contra Baal (17–22)', 8, 27, '1Rs 8:27'],
  12: ['Jeremias (trad.)', 'c. 560–540 a.C.', 'Exilados na Babilônia', 'Declínio dos dois reinos até o cativeiro', 'Ministério de Eliseu (1–8)', 'Queda de Israel pela Assíria (9–17)', 'Reformas e queda de Judá (18–25)', 17, 13, '2Rs 17:13'],
  13: ['Esdras (trad.)', 'c. 450–425 a.C.', 'Remanescente pós-exílico', 'História sacerdotal centrada em Davi e no culto', 'Genealogias de Adão às tribos (1–9)', 'Reinado de Davi e a Arca (10–21)', 'Preparativos para o Templo (22–29)', 29, 11, '1Cr 29:11'],
  14: ['Esdras (trad.)', 'c. 450–425 a.C.', 'Remanescente pós-exílico', 'Fidelidade ao Templo e avivamentos em Judá', 'Salomão e a dedicação do Templo (1–9)', 'Reis de Judá: reformas e quedas (10–35)', 'Exílio e decreto de Ciro (36)', 7, 14, '2Cr 7:14'],
  15: ['Esdras', 'c. 450–440 a.C.', 'Judeus retornados do exílio', 'Reconstrução do Templo e restauração da Lei', 'Primeiro retorno e reconstrução do Templo (1–6)', 'Retorno de Esdras (7–8)', 'Reforma espiritual do povo (9–10)', 7, 10, 'Ed 7:10'],
  16: ['Neemias', 'c. 430 a.C.', 'Comunidade em Jerusalém', 'Reconstrução dos muros e renovação da aliança', 'Reconstrução dos muros em 52 dias (1–6)', 'Leitura da Lei e renovação da aliança (7–10)', 'Dedicação e reformas finais (11–13)', 8, 10, 'Ne 8:10'],
  17: ['Mardoqueu (trad.)', 'c. 460 a.C.', 'Judeus na diáspora persa', 'Providência oculta de Deus preservando seu povo', 'Ascensão de Ester como rainha (1–2)', 'Trama de Hamã e coragem de Ester (3–7)', 'Livramento e festa de Purim (8–10)', 4, 14, 'Et 4:14'],
  18: ['Desconhecido', 'Patriarcal / Monarquia', 'Sábios e sofredores', 'Sofrimento do justo e soberania insondável de Deus', 'Prólogo e provação de Jó (1–2)', 'Diálogos com os amigos e Eliú (3–37)', 'Discurso de Deus no redemoinho e restauração (38–42)', 42, 5, 'Jó 42:5'],
  19: ['Davi e outros', 'c. 1440–450 a.C.', 'Adoradores de todas as eras', 'Hinário e livro de orações: lamento, confiança e louvor', 'Livros I–II: Davi e súplicas (1–72)', 'Livros III–IV: Crise e reinado de Deus (73–106)', 'Livro V: Redenção e Aleluia final (107–150)', 23, 1, 'Sl 23:1'],
  20: ['Salomão e sábios', 'c. 970–700 a.C.', 'Jovens e líderes', 'Sabedoria prática fundamentada no temor do Senhor', 'Discursos sobre o valor da sabedoria (1–9)', 'Provérbios de Salomão (10–29)', 'Palavras de Agur, Lemuel e a mulher virtuosa (30–31)', 1, 7, 'Pv 1:7'],
  21: ['Salomão (Pregador)', 'c. 935 a.C.', 'Buscadores de sentido', 'Vaidade da vida sem Deus e temor do Criador', 'Busca de sentido debaixo do sol (1–6)', 'Sabedoria diante das limitações (7–11)', 'Conclusão: teme a Deus e guarda os mandamentos (12)', 12, 13, 'Ec 12:13'],
  22: ['Salomão', 'c. 965 a.C.', 'Israel', 'Celebração poética do amor conjugal fiel', 'Cortejo e desejo mútuo (1–3)', 'Casamento e união (3–5)', 'Maturidade e força do amor (5–8)', 8, 6, 'Ct 8:6–7'],
  23: ['Isaías', 'c. 740–680 a.C.', 'Judá e Jerusalém', 'Juízo sobre o pecado e salvação pelo Servo Sofredor', 'Oráculos de juízo e promessa messiânica (1–35)', 'Interlúdio histórico de Ezequias (36–39)', 'Consolo, Servo Sofredor e novos céus (40–66)', 53, 5, 'Is 53:5'],
  24: ['Jeremias', 'c. 627–580 a.C.', 'Judá às vésperas do exílio', 'Chamado ao arrependimento e promessa da Nova Aliança', 'Advertências a Judá (1–29)', 'Livro da Consolação e Nova Aliança (30–33)', 'Queda de Jerusalém e oráculos às nações (34–52)', 31, 31, 'Jr 31:31–33'],
  25: ['Jeremias', 'c. 586 a.C.', 'Sobreviventes de Jerusalém', 'Lamento pela destruição de Sião e esperança na misericórdia', 'Desolação de Jerusalém (1–2)', 'Esperança no centro do lamento (3)', 'Confissão e clamor por restauração (4–5)', 3, 22, 'Lm 3:22–23'],
  26: ['Ezequiel', 'c. 593–571 a.C.', 'Exilados na Babilônia', 'Glória do Senhor, responsabilidade pessoal e restauração', 'Juízo sobre Jerusalém e saída da glória (1–24)', 'Oráculos contra as nações (25–32)', 'Vale de ossos secos e novo Templo (33–48)', 36, 26, 'Ez 36:26'],
  27: ['Daniel', 'c. 605–536 a.C.', 'Exilados na Babilônia/Pérsia', 'Soberania de Deus sobre todos os impérios humanos', 'Fidelidade de Daniel e amigos na corte (1–6)', 'Visões dos quatro impérios e Filho do Homem (7–9)', 'Profecia final e ressurreição (10–12)', 7, 14, 'Dn 7:14'],
  28: ['Oseias', 'c. 755–715 a.C.', 'Reino do Norte (Israel)', 'Amor conjugal inabalável de Deus por um povo infiel', 'Casamento simbólico de Oseias (1–3)', 'Acusações de infidelidade a Israel (4–10)', 'Compaixão divina e cura futura (11–14)', 6, 6, 'Os 6:6'],
  29: ['Joel', 'c. 835 ou 500 a.C.', 'Judá', 'Dia do Senhor, arrependimento e derramamento do Espírito', 'Praga de gafanhotos e clamor (1–2:17)', 'Restauração e promessa do Espírito (2:18–32)', 'Juízo das nações e bênção em Sião (3)', 2, 28, 'Jl 2:28'],
  30: ['Amós', 'c. 760 a.C.', 'Israel (Reino do Norte)', 'Justiça social e juízo sobre a religiosidade hipócrita', 'Juízo sobre as nações e Israel (1–2)', 'Sermões contra injustiça e culto vazio (3–6)', 'Cinco visões e restauração do tabernáculo de Davi (7–9)', 5, 24, 'Am 5:24'],
  31: ['Obadias', 'c. 586 a.C.', 'Judá / Edom', 'Queda do orgulho de Edom e triunfo do Reino de Deus', 'Condenação do orgulho de Edom (1–9)', 'Traição contra o irmão Jacó (10–14)', 'Dia do Senhor e o reino é do Senhor (15–21)', 1, 21, 'Ob 1:21'],
  32: ['Jonas', 'c. 760 a.C.', 'Israel', 'Misericórdia universal de Deus até para os inimigos', 'Fuga de Jonas e o grande peixe (1–2)', 'Pregação e arrependimento de Nínive (3)', 'Lição de Deus sobre a compaixão (4)', 4, 2, 'Jn 4:2'],
  33: ['Miqueias', 'c. 735–700 a.C.', 'Samaria e Jerusalém', 'Juízo contra líderes corruptos e o Governante de Belém', 'Juízo sobre Samaria e Judá (1–3)', 'Promessa do Reino e do Messias de Belém (4–5)', 'O que o Senhor pede e perdão incomparável (6–7)', 6, 8, 'Mq 6:8'],
  34: ['Naum', 'c. 663–612 a.C.', 'Judá (sobre Nínive)', 'Queda justa da cruel Nínive e consolo para Judá', 'Caráter justo e protetor de Deus (1)', 'Cerco e saque de Nínive (2)', 'Ruína irreversível da cidade sanguinária (3)', 1, 7, 'Na 1:7'],
  35: ['Habacuque', 'c. 609–605 a.C.', 'Judá', 'Da dúvida diante da injustiça à fé inabalável', 'Duas queixas do profeta e respostas de Deus (1–2)', 'Cinco ais contra a Babilônia (2:6–20)', 'Oração de adoração mesmo sem colheita (3)', 2, 4, 'Hc 2:4'],
  36: ['Sofonias', 'c. 630 a.C.', 'Judá no reinado de Josias', 'Grande Dia do Senhor e alegria sobre o remanescente', 'Juízo universal e sobre Judá (1)', 'Chamado à humildade e juízo às nações (2–3:8)', 'Cântico de alegria de Deus sobre Sião (3:9–20)', 3, 17, 'Sf 3:17'],
  37: ['Ageu', '520 a.C.', 'Judeus em Jerusalém', 'Priorizar a reconstrução da Casa de Deus', 'Chamado para retomar o Templo (1)', 'A glória da segunda casa será maior (2:1–9)', 'Bênção sobre o trabalho fiel e Zorobabel (2:10–23)', 2, 9, 'Ag 2:9'],
  38: ['Zacarias', '520–480 a.C.', 'Comunidade pós-exílica', 'Encorajamento pelo Templo e profecias do Rei Messias', 'Oito visões noturnas de restauração (1–6)', 'Jejum verdadeiro e bênçãos futuras (7–8)', 'Rei humilde, Pastor ferido e vitória final (9–14)', 4, 6, 'Zc 4:6'],
  39: ['Malaquias', 'c. 430 a.C.', 'Judá pós-exílico', 'Fidelidade no culto, no casamento e espera do Mensageiro', 'Amor de Deus e repreensão aos sacerdotes (1–2)', 'Fidelidade conjugal, dízimos e o Mensageiro (2:10–3)', 'Sol da Justiça e promessa de Elias (4)', 3, 1, 'Ml 3:1'],
  40: ['Mateus', 'c. 50–70 d.C.', 'Cristãos judeus', 'Jesus é o Rei Messias que cumpre as Escrituras', 'Nascimento, batismo e Sermão do Monte (1–7)', 'Milagres, parábolas e conflito crescente (8–20)', 'Paixão, ressurreição e Grande Comissão (21–28)', 28, 19, 'Mt 28:19–20'],
  41: ['Marcos', 'c. 55–65 d.C.', 'Cristãos gentios (Roma)', 'Jesus é o Filho de Deus que veio servir e dar a vida', 'Ministério dinâmico na Galileia (1–8:26)', 'Caminho da cruz e discipulado (8:27–10)', 'Última semana, cruz e túmulo vazio (11–16)', 10, 45, 'Mc 10:45'],
  42: ['Lucas', 'c. 60–62 d.C.', 'Teófilo e gentios', 'Jesus é o Salvador compassivo de todos os povos', 'Infância e ministério na Galileia (1–9:50)', 'Viagem a Jerusalém e parábolas exclusivas (9:51–19:27)', 'Paixão, Emaús e ascensão (19:28–24)', 19, 10, 'Lc 19:10'],
  43: ['João', 'c. 80–90 d.C.', 'Igrejas da Ásia e todos os leitores', 'Jesus é o Verbo divino; crer nele traz vida eterna', 'Livro dos Sinais: 7 milagres e discursos (1–12)', 'Discurso do Cenáculo e oração sacerdotal (13–17)', 'Cruz, ressurreição e restauração de Pedro (18–21)', 20, 31, 'Jo 20:31'],
  44: ['Lucas', 'c. 62–64 d.C.', 'Teófilo e a Igreja', 'Expansão do Evangelho pelo Espírito até os confins da terra', 'Pentecostes e igreja em Jerusalém (1–7)', 'Judeia, Samaria e conversão de Paulo (8–12)', 'Viagens missionárias até Roma (13–28)', 1, 8, 'At 1:8'],
  45: ['Paulo', 'c. 57 d.C.', 'Igreja em Roma', 'O Evangelho é o poder de Deus: justificação pela fé', 'Pecado universal e justificação pela fé (1–5)', 'Vida no Espírito e soberania de Deus (6–11)', 'Ética cristã, unidade e missão (12–16)', 1, 16, 'Rm 1:16–17'],
  46: ['Paulo', 'c. 55 d.C.', 'Igreja em Corinto', 'Unidade, santidade e amor na igreja local', 'Divisões, sabedoria da cruz e moralidade (1–7)', 'Liberdade cristã, Ceia e dons espirituais (8–14)', 'Ressurreição dos mortos e coleta (15–16)', 13, 13, '1Co 13:13'],
  47: ['Paulo', 'c. 55–56 d.C.', 'Igreja em Corinto', 'Poder de Deus aperfeiçoado na fraqueza do ministro', 'Consolo e ministério da Nova Aliança (1–7)', 'Generosidade na oferta aos santos (8–9)', 'Defesa do apostolado e glória na fraqueza (10–13)', 12, 9, '2Co 12:9'],
  48: ['Paulo', 'c. 49 d.C.', 'Igrejas da Galácia', 'Liberdade em Cristo contra o legalismo', 'Defesa do Evangelho da graça (1–2)', 'Fé vs. obras da lei e filiação (3–4)', 'Liberdade no Espírito e fruto do Espírito (5–6)', 2, 20, 'Gl 2:20'],
  49: ['Paulo', 'c. 60–62 d.C.', 'Igreja em Éfeso e Ásia', 'Riquezas em Cristo e unidade do Corpo (Igreja)', 'Bênçãos espirituais e salvação pela graça (1–2)', 'Mistério da Igreja unida (3)', 'Vida digna, família e armadura de Deus (4–6)', 2, 8, 'Ef 2:8–9'],
  50: ['Paulo', 'c. 61–62 d.C.', 'Igreja em Filipos', 'Alegria inabalável em Cristo mesmo na prisão', 'Avanço do Evangelho na prisão (1)', 'Humildade de Cristo e exemplo de serviço (2)', 'Conhecer a Cristo e contentamento (3–4)', 4, 4, 'Fp 4:4'],
  51: ['Paulo', 'c. 60–62 d.C.', 'Igreja em Colossos', 'Supremacia absoluta e suficiência de Cristo', 'Cristo é a imagem do Deus invisível (1)', 'Alerta contra filosofias vazias (2)', 'Nova vida em Cristo nas relações (3–4)', 1, 18, 'Cl 1:18'],
  52: ['Paulo', 'c. 51 d.C.', 'Igreja em Tessalônica', 'Perseverança, santidade e esperança na volta de Cristo', 'Gratidão pela fé dos tessalonicenses (1–3)', 'Santificação e consolo sobre a volta de Jesus (4)', 'Vigilância e vida comunitária (5)', 4, 16, '1Ts 4:16–17'],
  53: ['Paulo', 'c. 51–52 d.C.', 'Igreja em Tessalônica', 'Firmeza na perseguição e clareza sobre o Dia do Senhor', 'Encorajamento em meio às aflições (1)', 'Sinais antes do Dia do Senhor (2)', 'Oração e trabalho diligente (3)', 3, 3, '2Ts 3:3'],
  54: ['Paulo', 'c. 62–64 d.C.', 'Timóteo em Éfeso', 'Sã doutrina e ordem pastoral na casa de Deus', 'Combate a falsos ensinos e oração (1–2)', 'Qualificações de presbíteros e diáconos (3)', 'Cuidado pastoral e piedade com contentamento (4–6)', 3, 15, '1Tm 3:15'],
  55: ['Paulo', 'c. 66–67 d.C.', 'Timóteo (testamento de Paulo)', 'Fidelidade corajosa ao Evangelho e à Escritura', 'Reaviva o dom e sofre pelo Evangelho (1–2)', 'Tempos difíceis e inspiração das Escrituras (3)', 'Prega a Palavra: combati o bom combate (4)', 3, 16, '2Tm 3:16–17'],
  56: ['Paulo', 'c. 63–65 d.C.', 'Tito em Creta', 'Sã doutrina que produz boas obras', 'Liderança sadia nas igrejas de Creta (1)', 'Conduta cristã e a graça educadora (2)', 'Renovação pelo Espírito e boas obras (3)', 2, 11, 'Tt 2:11–12'],
  57: ['Paulo', 'c. 60–62 d.C.', 'Filemom em Colossos', 'Reconciliação e fraternidade cristã transformadora', 'Elogio ao amor e fé de Filemom (1:1–7)', 'Intercessão por Onésimo como irmão (1:8–20)', 'Confiança na obediência e saudações (1:21–25)', 1, 16, 'Fm 1:16'],
  58: ['Desconhecido', 'c. 65–69 d.C.', 'Cristãos hebreus', 'Superioridade absoluta de Cristo e da Nova Aliança', 'Cristo superior aos anjos e a Moisés (1–4)', 'Sumo Sacerdote eterno e sacrifício único (5–10)', 'Galeria da fé e perseverança (11–13)', 12, 2, 'Hb 12:2'],
  59: ['Tiago (irmão de Jesus)', 'c. 45–49 d.C.', 'Judeus cristãos na dispersão', 'Sabedoria prática e fé genuína demonstrada em obras', 'Provações, prática da Palavra e parcialidade (1–2)', 'Fé com obras e domínio da língua (2–3)', 'Humildade, paciência e poder da oração (4–5)', 1, 22, 'Tg 1:22'],
  60: ['Pedro', 'c. 62–64 d.C.', 'Cristãos na Ásia Menor', 'Esperança viva e firmeza sob perseguição', 'Salvação preciosa e povo santo (1–2:10)', 'Testemunho nobre no sofrimento (2:11–4)', 'Liderança humilde e resistência firme (5)', 2, 9, '1Pe 2:9'],
  61: ['Pedro', 'c. 65–68 d.C.', 'Igrejas da Ásia Menor', 'Crescer na graça e resistir a falsos mestres', 'Crescimento espiritual e Palavra profética (1)', 'Alerta contra falsos mestres (2)', 'Certeza da volta de Cristo e novos céus (3)', 3, 18, '2Pe 3:18'],
  62: ['João', 'c. 85–95 d.C.', 'Igrejas da Ásia', 'Certeza da vida eterna: luz, amor e verdade', 'Deus é luz: comunhão e confissão (1–2)', 'Filhos de Deus e amor prático (3–4)', 'Vitória da fé e segurança eterna (5)', 5, 13, '1Jo 5:13'],
  63: ['João', 'c. 85–95 d.C.', 'Senhora eleita (igreja)', 'Andar na verdade e no amor com discernimento', 'Alegria por andar na verdade e amor (1:1–6)', 'Cuidado com enganadores que negam a encarnação (1:7–11)', 'Esperança de encontro pessoal (1:12–13)', 1, 6, '2Jo 1:6'],
  64: ['João', 'c. 85–95 d.C.', 'Gaio', 'Hospitalidade fiel aos obreiros da verdade', 'Elogio à fidelidade de Gaio (1:1–8)', 'Contraste entre Diótrefes e Demétrio (1:9–12)', 'Saudação final (1:13–15)', 1, 4, '3Jo 1:4'],
  65: ['Judas (irmão de Jesus)', 'c. 65–80 d.C.', 'Cristãos em geral', 'Batalhar pela fé uma vez entregue aos santos', 'Chamado a defender a fé (1:1–4)', 'Exemplos de juízo contra falsos mestres (1:5–16)', 'Edificação na fé e doxologia final (1:17–25)', 1, 3, 'Jd 1:3'],
  66: ['João', 'c. 95 d.C.', 'Sete Igrejas da Ásia', 'Vitória definitiva do Cordeiro e Nova Criação', 'Visão de Cristo e cartas às 7 igrejas (1–3)', 'Trono, selos, trombetas e taças (4–18)', 'Retorno de Cristo, juízo e Nova Jerusalém (19–22)', 21, 4, 'Ap 21:4']
};

export function renderBriefingTab(containerEl, {
  selectedBiblePath = '',
  initialBook = 1,
  onNavigateVerse = null,
  onOpenWordsForBook = null,
  onOpenArcsForBook = null
} = {}) {
  if (!containerEl) return () => {};

  let bookId = Math.max(1, Math.min(66, Number(initialBook) || 1));
  let topWords = [];
  let loadingWords = false;
  let placesCount = 0;
  let topPlaces = [];
  let abortCtrl = null;
  let reqSeq = 0;
  let destroyed = false;

  function getActiveBible() {
    const bibles = store.getBibles();
    return bibles.find((b) => b.path === selectedBiblePath) || store.getActiveBible() || bibles[0] || null;
  }

  function cancelWords() {
    if (abortCtrl) {
      try { abortCtrl.abort(); } catch (err) { /* noop */ }
      abortCtrl = null;
    }
    loadingWords = false;
  }

  async function loadDynamicSignals() {
    cancelWords();
    const seq = ++reqSeq;

    // 1. Locais geográficos do livro (instantâneo via gazetteer offline)
    await ensureBiblePlacesLoaded().catch(() => false);
    if (destroyed || seq !== reqSeq) return;
    const bookPlaces = getDatasetLocationsForBook(bookId, { limit: 6 }) || [];
    placesCount = bookPlaces.length;
    topPlaces = bookPlaces.slice(0, 5);
    render();

    // 2. Top 6 palavras-chave do livro na Bíblia ativa
    const bible = getActiveBible();
    if (!bible) return;
    abortCtrl = new AbortController();
    loadingWords = true;
    topWords = [];
    render();

    try {
      const res = await analyzeBibleTextScope({
        bible,
        scope: { type: 'book', book: bookId },
        mode: 'words',
        filterStopwords: true,
        thematicFocus: true,
        minLength: 3,
        maxWords: 12,
        signal: abortCtrl.signal
      });
      if (destroyed || seq !== reqSeq) return;
      loadingWords = false;
      abortCtrl = null;
      topWords = (res && Array.isArray(res.words) ? res.words : []).slice(0, 6);
      render();
    } catch (err) {
      if (destroyed || seq !== reqSeq) return;
      loadingWords = false;
      abortCtrl = null;
      render();
    }
  }

  function render() {
    if (destroyed || !containerEl) return;
    const meta = BOOK_BRIEFINGS[bookId] || BOOK_BRIEFINGS[1];
    const [author, dateStr, audience, theme, act1, act2, act3, refCh, refV, refLbl] = meta;
    const chapters = CANON_CHAPTER_COUNTS[bookId] || 1;
    const testament = bookId <= 39 ? 'Antigo Testamento' : 'Novo Testamento';

    const bookOptions = [];
    for (let b = 1; b <= 66; b++) {
      bookOptions.push(`<option value="${b}" ${b === bookId ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`);
    }

    containerEl.innerHTML = `
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Briefing de 60 Segundos ("Antes de Ler o Livro")</span>
          <span style="font-size:11.5px;color:var(--text-muted);">${escapeHtml(testament)}</span>
        </div>
        <div class="vs-controls-grid">
          <select class="vs-select" id="vs-brief-book" aria-label="Escolher livro">${bookOptions.join('')}</select>
          <button type="button" class="vs-chip-btn is-active" id="vs-brief-read">&#128214; Ler ${escapeHtml(getBookName(bookId))} 1</button>
        </div>
      </section>

      <div class="vs-kpi-grid">
        <div class="vs-kpi-card">
          <span class="vs-kpi-label">Autor Tradicional</span>
          <span class="vs-kpi-value" style="font-size:15px;">${escapeHtml(author)}</span>
          <span class="vs-kpi-sub">${escapeHtml(dateStr)}</span>
        </div>
        <div class="vs-kpi-card">
          <span class="vs-kpi-label">Destinatários</span>
          <span class="vs-kpi-value" style="font-size:14.5px;">${escapeHtml(audience)}</span>
          <span class="vs-kpi-sub">${chapters} capítulo(s)</span>
        </div>
        <div class="vs-kpi-card">
          <span class="vs-kpi-label">Versículo-Chave</span>
          <span class="vs-kpi-value" style="font-size:15px;">${escapeHtml(refLbl)}</span>
          <span class="vs-kpi-sub"><button type="button" class="vs-chip-btn" id="vs-brief-keyref" style="padding:2px 8px;font-size:11px;margin-top:2px;">Abrir versículo</button></span>
        </div>
        <div class="vs-kpi-card">
          <span class="vs-kpi-label">Cenário Geográfico</span>
          <span class="vs-kpi-value" style="font-size:15px;">${placesCount > 0 ? `${formatIntBr(placesCount)}+ locais` : 'Temático'}</span>
          <span class="vs-kpi-sub">${topPlaces.length ? escapeHtml(topPlaces.slice(0, 2).map((p) => p.name).join(', ')) : 'Poucos topônimos'}</span>
        </div>
      </div>

      <section class="vs-card">
        <div class="vs-card-title">Ideia Central &amp; Estrutura em 3 Atos</div>
        <div style="padding:9px 11px;border-radius:10px;border-left:4px solid var(--accent,#2561a0);background:var(--bg-app,#f7f5f0);font-size:13px;font-weight:700;line-height:1.4;">
          ${escapeHtml(theme)}
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px;">
          <div style="padding:10px;border-radius:10px;border:1px solid var(--border,rgba(0,0,0,0.1));background:var(--bg-app,#f7f5f0);">
            <div style="font-size:11px;font-weight:800;color:#2563eb;text-transform:uppercase;">Ato 1</div>
            <div style="font-size:12.5px;margin-top:3px;line-height:1.38;">${escapeHtml(act1)}</div>
          </div>
          <div style="padding:10px;border-radius:10px;border:1px solid var(--border,rgba(0,0,0,0.1));background:var(--bg-app,#f7f5f0);">
            <div style="font-size:11px;font-weight:800;color:#0d9488;text-transform:uppercase;">Ato 2</div>
            <div style="font-size:12.5px;margin-top:3px;line-height:1.38;">${escapeHtml(act2)}</div>
          </div>
          <div style="padding:10px;border-radius:10px;border:1px solid var(--border,rgba(0,0,0,0.1));background:var(--bg-app,#f7f5f0);">
            <div style="font-size:11px;font-weight:800;color:#7c3aed;text-transform:uppercase;">Ato 3</div>
            <div style="font-size:12.5px;margin-top:3px;line-height:1.38;">${escapeHtml(act3)}</div>
          </div>
        </div>
      </section>

      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Palavras-Chave Dominantes &amp; Atalhos</span>
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn" id="vs-brief-words">&#9729;&#65039; Nuvem completa</button>
            <button type="button" class="vs-chip-btn" id="vs-brief-arcs">&#127752; Ver Arcos</button>
          </div>
        </div>
        <div class="vs-seg-row">
          ${loadingWords
            ? '<span style="font-size:12px;color:var(--text-muted);">Calculando vocabulário principal...</span>'
            : (topWords.length
                ? topWords.map((w) => `<span class="vs-chip-btn" style="cursor:default;"><strong>${escapeHtml(w.label)}</strong> <span style="opacity:0.7;">(${formatIntBr(w.count)}×)</span></span>`).join('')
                : '<span style="font-size:12px;color:var(--text-muted);">Bíblia ativa sem texto para este livro.</span>')}
        </div>
      </section>
    `;

    containerEl.querySelector('#vs-brief-book')?.addEventListener('change', (ev) => {
      bookId = Number(ev.target.value) || 1;
      loadDynamicSignals();
    });

    containerEl.querySelector('#vs-brief-read')?.addEventListener('click', () => {
      if (typeof onNavigateVerse === 'function') onNavigateVerse({ book: bookId, chapter: 1, verse: 1 });
    });

    containerEl.querySelector('#vs-brief-keyref')?.addEventListener('click', () => {
      if (typeof onNavigateVerse === 'function') onNavigateVerse({ book: bookId, chapter: refCh, verse: refV });
    });

    containerEl.querySelector('#vs-brief-words')?.addEventListener('click', () => {
      if (typeof onOpenWordsForBook === 'function') onOpenWordsForBook(bookId);
    });

    containerEl.querySelector('#vs-brief-arcs')?.addEventListener('click', () => {
      if (typeof onOpenArcsForBook === 'function') onOpenArcsForBook(bookId);
    });
  }

  render();
  loadDynamicSignals();

  return () => {
    destroyed = true;
    cancelWords();
  };
}

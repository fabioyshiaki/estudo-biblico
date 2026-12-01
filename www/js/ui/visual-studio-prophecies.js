import { normalizeWordKey } from '../formats/analytics-service.js';
import { escapeHtml } from './visual-studio-renderers.js';

const PURPOSE_META = {
  messianic: { label: 'Messiânica', color: '#2563eb' },
  judgment: { label: 'Juízo / Advertência', color: '#e11d48' },
  restoration: { label: 'Restauração / Promessa', color: '#059669' },
  mission: { label: 'Igreja / Missão', color: '#0d9488' },
  eschatology: { label: 'Escatologia / Fim', color: '#7c3aed' }
};

const STATUS_META = {
  fulfilled_bible: { label: 'Cumprida na Bíblia', color: '#059669' },
  fulfilled_history: { label: 'Cumprida na História', color: '#0284c7' },
  partial: { label: 'Parcial (Já / Ainda Não)', color: '#d97706' },
  pending: { label: 'Pendente / Futura', color: '#7c3aed' }
};

// Estrutura: { origin: 'AT'|'NT', purpose, status, prophet, target, title, note, prop: {book,ch,v,lbl}, fulf: {book,ch,v,lbl}|null }
const PROPHECIES_DATA = [
  // ==================== MESSIÂNICAS (AT -> NT) ====================
  { origin: 'AT', purpose: 'messianic', status: 'fulfilled_bible', prophet: 'Deus (Moisés)', target: 'Humanidade / Serpente', title: 'Semente da mulher ferirá a cabeça da serpente', note: 'Protoevangelho: vitória do Redentor sobre o mal.', prop: { book: 1, ch: 3, v: 15, lbl: 'Gn 3:15' }, fulf: { book: 48, ch: 4, v: 4, lbl: 'Gl 4:4; Hb 2:14' } },
  { origin: 'AT', purpose: 'messianic', status: 'fulfilled_bible', prophet: 'Deus (Moisés)', target: 'Abraão / Nações', title: 'Descendente de Abraão abençoará todas as famílias', note: 'Cumprida em Cristo, o descendente único (Gl 3:16).', prop: { book: 1, ch: 12, v: 3, lbl: 'Gn 12:3' }, fulf: { book: 48, ch: 3, v: 16, lbl: 'Gl 3:16; Mt 1:1' } },
  { origin: 'AT', purpose: 'messianic', status: 'fulfilled_bible', prophet: 'Jacó', target: 'Tribo de Judá', title: 'O cetro não se apartará de Judá', note: 'A linhagem real messiânica viria da tribo de Judá.', prop: { book: 1, ch: 49, v: 10, lbl: 'Gn 49:10' }, fulf: { book: 42, ch: 3, v: 33, lbl: 'Lc 3:33; Ap 5:5' } },
  { origin: 'AT', purpose: 'messianic', status: 'fulfilled_bible', prophet: 'Balaão', target: 'Israel / Moabe', title: 'Uma estrela procederá de Jacó', note: 'Anúncio do governante messiânico vindo de Israel.', prop: { book: 4, ch: 24, v: 17, lbl: 'Nm 24:17' }, fulf: { book: 40, ch: 2, v: 2, lbl: 'Mt 2:2; Ap 22:16' } },
  { origin: 'AT', purpose: 'messianic', status: 'fulfilled_bible', prophet: 'Moisés', target: 'Israel', title: 'Um profeta semelhante a Moisés', note: 'Aquele a quem o povo deveria ouvir absolutamente.', prop: { book: 5, ch: 18, v: 15, lbl: 'Dt 18:15–18' }, fulf: { book: 44, ch: 3, v: 22, lbl: 'At 3:22–26' } },
  { origin: 'AT', purpose: 'messianic', status: 'fulfilled_bible', prophet: 'Natã', target: 'Davi', title: 'Trono eterno da casa de Davi', note: 'Aliança Davídica cumprida no reinado eterno de Jesus.', prop: { book: 10, ch: 7, v: 12, lbl: '2Sm 7:12–16' }, fulf: { book: 42, ch: 1, v: 32, lbl: 'Lc 1:32–33' } },
  { origin: 'AT', purpose: 'messianic', status: 'fulfilled_bible', prophet: 'Isaías', target: 'Casa de Davi / Judá', title: 'A virgem conceberá e dará à luz Emanuel', note: 'Nascimento virginal de Jesus, Deus conosco.', prop: { book: 23, ch: 7, v: 14, lbl: 'Is 7:14' }, fulf: { book: 40, ch: 1, v: 22, lbl: 'Mt 1:22–23' } },
  { origin: 'AT', purpose: 'messianic', status: 'fulfilled_bible', prophet: 'Isaías', target: 'Galileia / Judá', title: 'Grande luz brilhará na Galileia dos gentios', note: 'Início do ministério público de Jesus em Cafarnaum.', prop: { book: 23, ch: 9, v: 1, lbl: 'Is 9:1–2' }, fulf: { book: 40, ch: 4, v: 13, lbl: 'Mt 4:13–16' } },
  { origin: 'AT', purpose: 'messianic', status: 'fulfilled_bible', prophet: 'Isaías', target: 'Judá / Nações', title: 'Precursor clamando no deserto', note: 'Ministério preparatório de João Batista.', prop: { book: 23, ch: 40, v: 3, lbl: 'Is 40:3' }, fulf: { book: 40, ch: 3, v: 1, lbl: 'Mt 3:1–3' } },
  { origin: 'AT', purpose: 'messianic', status: 'fulfilled_bible', prophet: 'Isaías', target: 'Israel / Nações', title: 'Servo Sofredor ferido pelas nossas transgressões', note: 'Morte expiatória, silêncio no julgamento e sepultamento com o rico.', prop: { book: 23, ch: 53, v: 4, lbl: 'Is 53:4–12' }, fulf: { book: 44, ch: 8, v: 32, lbl: 'At 8:32–35; 1Pe 2:24' } },
  { origin: 'AT', purpose: 'messianic', status: 'fulfilled_bible', prophet: 'Isaías', target: 'Aflitos / Israel', title: 'Ungido para pregar boas-novas aos pobres', note: 'Lida por Jesus na sinagoga de Nazaré como cumprida.', prop: { book: 23, ch: 61, v: 1, lbl: 'Is 61:1–2' }, fulf: { book: 42, ch: 4, v: 18, lbl: 'Lc 4:18–21' } },
  { origin: 'AT', purpose: 'messianic', status: 'fulfilled_bible', prophet: 'Miqueias', target: 'Belém / Israel', title: 'Governante eterno nascido em Belém Efrata', note: 'Local exato do nascimento de Jesus na Judeia.', prop: { book: 33, ch: 5, v: 2, lbl: 'Mq 5:2' }, fulf: { book: 40, ch: 2, v: 1, lbl: 'Mt 2:1–6' } },
  { origin: 'AT', purpose: 'messianic', status: 'fulfilled_bible', prophet: 'Oseias', target: 'Israel', title: 'Do Egito chamei o meu Filho', note: 'Fuga da família de Jesus para o Egito e retorno.', prop: { book: 28, ch: 11, v: 1, lbl: 'Os 11:1' }, fulf: { book: 40, ch: 2, v: 14, lbl: 'Mt 2:14–15' } },
  { origin: 'AT', purpose: 'messianic', status: 'fulfilled_bible', prophet: 'Zacarias', target: 'Jerusalém', title: 'Rei humilde entrando montado num jumentinho', note: 'Entrada triunfal de Jesus em Jerusalém.', prop: { book: 38, ch: 9, v: 9, lbl: 'Zc 9:9' }, fulf: { book: 40, ch: 21, v: 4, lbl: 'Mt 21:4–9' } },
  { origin: 'AT', purpose: 'messianic', status: 'fulfilled_bible', prophet: 'Zacarias', target: 'Israel', title: 'Vendido por 30 moedas de prata ao oleiro', note: 'Traição de Judas e destino das moedas no campo do oleiro.', prop: { book: 38, ch: 11, v: 12, lbl: 'Zc 11:12–13' }, fulf: { book: 40, ch: 26, v: 15, lbl: 'Mt 26:15; 27:7' } },
  { origin: 'AT', purpose: 'messianic', status: 'fulfilled_bible', prophet: 'Zacarias', target: 'Jerusalém / Israel', title: 'Olharão para aquele a quem traspassaram', note: 'Lança no lado de Jesus na cruz e arrependimento futuro.', prop: { book: 38, ch: 12, v: 10, lbl: 'Zc 12:10' }, fulf: { book: 43, ch: 19, v: 37, lbl: 'Jo 19:37; Ap 1:7' } },
  { origin: 'AT', purpose: 'messianic', status: 'fulfilled_bible', prophet: 'Zacarias', target: 'Israel', title: 'Fere o Pastor e as ovelhas se dispersarão', note: 'Fuga dos discípulos na noite da prisão no Getsêmani.', prop: { book: 38, ch: 13, v: 7, lbl: 'Zc 13:7' }, fulf: { book: 40, ch: 26, v: 31, lbl: 'Mt 26:31,56' } },
  { origin: 'AT', purpose: 'messianic', status: 'fulfilled_bible', prophet: 'Malaquias', target: 'Judá / Templo', title: 'Mensageiro preparará o caminho antes do Senhor', note: 'João Batista preparando o caminho para a vinda de Cristo.', prop: { book: 39, ch: 3, v: 1, lbl: 'Ml 3:1' }, fulf: { book: 41, ch: 1, v: 2, lbl: 'Mc 1:2–4; Mt 11:10' } },
  { origin: 'AT', purpose: 'messianic', status: 'fulfilled_bible', prophet: 'Davi', target: 'Israel', title: 'Ressurreição sem ver corrupção', note: 'Citada por Pedro em Pentecostes sobre a ressurreição de Jesus.', prop: { book: 19, ch: 16, v: 10, lbl: 'Sl 16:10' }, fulf: { book: 44, ch: 2, v: 27, lbl: 'At 2:27–32' } },
  { origin: 'AT', purpose: 'messianic', status: 'fulfilled_bible', prophet: 'Davi', target: 'Israel', title: 'Mãos e pés traspassados e sortes sobre as vestes', note: 'Detalhes precisos da crucificação no Gólgota.', prop: { book: 19, ch: 22, v: 16, lbl: 'Sl 22:16–18' }, fulf: { book: 43, ch: 19, v: 23, lbl: 'Jo 19:23–24; 20:25' } },
  { origin: 'AT', purpose: 'messianic', status: 'fulfilled_bible', prophet: 'Davi', target: 'Israel', title: 'Nenhum osso quebrado', note: 'Soldados não quebraram as pernas de Jesus na cruz.', prop: { book: 19, ch: 34, v: 20, lbl: 'Sl 34:20' }, fulf: { book: 43, ch: 19, v: 33, lbl: 'Jo 19:33–36' } },
  { origin: 'AT', purpose: 'messianic', status: 'fulfilled_bible', prophet: 'Davi', target: 'Israel', title: 'Traído por um amigo íntimo', note: 'Judas Iscariotes na Última Ceia.', prop: { book: 19, ch: 41, v: 9, lbl: 'Sl 41:9' }, fulf: { book: 43, ch: 13, v: 18, lbl: 'Jo 13:18' } },
  { origin: 'AT', purpose: 'messianic', status: 'fulfilled_bible', prophet: 'Asafe', target: 'Israel', title: 'Ensino por meio de parábolas', note: 'Método pedagógico de Jesus no ministério da Galileia.', prop: { book: 19, ch: 78, v: 2, lbl: 'Sl 78:2' }, fulf: { book: 40, ch: 13, v: 34, lbl: 'Mt 13:34–35' } },
  { origin: 'AT', purpose: 'messianic', status: 'fulfilled_bible', prophet: 'Davi', target: 'Israel', title: 'Ascensão à direita de Deus e sacerdócio eterno', note: 'Salmo mais citado no NT (Sacerdote segundo Melquisedeque).', prop: { book: 19, ch: 110, v: 1, lbl: 'Sl 110:1–4' }, fulf: { book: 58, ch: 5, v: 6, lbl: 'Hb 5:6; At 2:34' } },
  { origin: 'AT', purpose: 'messianic', status: 'fulfilled_bible', prophet: 'Salmista', target: 'Israel', title: 'A pedra rejeitada tornou-se a pedra angular', note: 'Rejeição de Jesus pelos líderes e sua exaltação por Deus.', prop: { book: 19, ch: 118, v: 22, lbl: 'Sl 118:22' }, fulf: { book: 60, ch: 2, v: 7, lbl: '1Pe 2:7; Mt 21:42' } },
  { origin: 'AT', purpose: 'messianic', status: 'fulfilled_bible', prophet: 'Daniel', target: 'Exilados / Israel', title: 'As 70 Semanas e a morte do Ungido', note: 'Cronologia profética até a manifestação e corte do Messias.', prop: { book: 27, ch: 9, v: 24, lbl: 'Dn 9:24–27' }, fulf: { book: 42, ch: 19, v: 42, lbl: 'Lc 19:42–44' } },

  // ==================== JUÍZO E ADVERTÊNCIA (AT) ====================
  { origin: 'AT', purpose: 'judgment', status: 'fulfilled_bible', prophet: 'Deus (Moisés)', target: 'Humanidade', title: 'Anúncio do Dilúvio após 120 anos', note: 'Juízo sobre a violência da terra nos dias de Noé.', prop: { book: 1, ch: 6, v: 3, lbl: 'Gn 6:3,13–17' }, fulf: { book: 1, ch: 7, v: 11, lbl: 'Gn 7:11–24' } },
  { origin: 'AT', purpose: 'judgment', status: 'fulfilled_bible', prophet: 'Deus (Moisés)', target: 'Abraão / Israel', title: 'Escravidão de 400 anos em terra estrangeira', note: 'Permanência de Israel no Egito e saída com grandes bens.', prop: { book: 1, ch: 15, v: 13, lbl: 'Gn 15:13–14' }, fulf: { book: 2, ch: 12, v: 40, lbl: 'Êx 12:40–41' } },
  { origin: 'AT', purpose: 'judgment', status: 'fulfilled_bible', prophet: 'Moisés', target: 'Israel', title: 'Maldições da Aliança e dispersão entre as nações', note: 'Advertência caso Israel abandonasse a Lei do Senhor.', prop: { book: 5, ch: 28, v: 15, lbl: 'Dt 28:15–68' }, fulf: { book: 12, ch: 25, v: 11, lbl: '2Rs 17:6; 25:11' } },
  { origin: 'AT', purpose: 'judgment', status: 'fulfilled_bible', prophet: 'Homem de Deus / Samuel', target: 'Casa de Eli', title: 'Queda do sacerdócio da casa de Eli', note: 'Morte de Hofni e Fineias no mesmo dia e deposição de Abiatar.', prop: { book: 9, ch: 2, v: 31, lbl: '1Sm 2:31–34' }, fulf: { book: 11, ch: 2, v: 27, lbl: '1Sm 4:11; 1Rs 2:27' } },
  { origin: 'AT', purpose: 'judgment', status: 'fulfilled_bible', prophet: 'Aías', target: 'Jeroboão I / Salomão', title: 'Divisão do Reino de Israel em 10 e 2 tribos', note: 'Dez tribos entregues a Jeroboão por causa da idolatria de Salomão.', prop: { book: 11, ch: 11, v: 29, lbl: '1Rs 11:29–39' }, fulf: { book: 11, ch: 12, v: 16, lbl: '1Rs 12:16–20' } },
  { origin: 'AT', purpose: 'judgment', status: 'fulfilled_bible', prophet: 'Homem de Deus', target: 'Altar de Betel', title: 'Josias profanaria o altar idólatra de Betel (por nome)', note: 'Anunciado cerca de 300 anos antes do nascimento do rei Josias.', prop: { book: 11, ch: 13, v: 2, lbl: '1Rs 13:2' }, fulf: { book: 12, ch: 23, v: 15, lbl: '2Rs 23:15–16' } },
  { origin: 'AT', purpose: 'judgment', status: 'fulfilled_bible', prophet: 'Elias', target: 'Acabe e Jezabel', title: 'Fim da dinastia de Acabe e morte de Jezabel', note: 'Cumprida na morte de Acabe em Ramote-Gileade e na revolta de Jeú.', prop: { book: 11, ch: 21, v: 19, lbl: '1Rs 21:19–24' }, fulf: { book: 12, ch: 9, v: 36, lbl: '1Rs 22:38; 2Rs 9:36' } },
  { origin: 'AT', purpose: 'judgment', status: 'fulfilled_bible', prophet: 'Oseias / Amós', target: 'Israel (Reino do Norte)', title: 'Queda de Samaria e exílio pela Assíria', note: 'Cumprida em 722 a.C. sob Salmaneser V e Sargão II.', prop: { book: 28, ch: 13, v: 16, lbl: 'Os 13:16; Am 5:27' }, fulf: { book: 12, ch: 17, v: 6, lbl: '2Rs 17:6' } },
  { origin: 'AT', purpose: 'judgment', status: 'fulfilled_bible', prophet: 'Isaías', target: 'Ezequias / Judá', title: 'Tesouros de Jerusalém levados para a Babilônia', note: 'Anunciada mais de um século antes do domínio babilônico.', prop: { book: 23, ch: 39, v: 6, lbl: 'Is 39:6–7' }, fulf: { book: 12, ch: 25, v: 13, lbl: '2Rs 25:13–17' } },
  { origin: 'AT', purpose: 'judgment', status: 'fulfilled_bible', prophet: 'Jeremias', target: 'Judá e Jerusalém', title: 'Cativeiro babilônico de 70 anos', note: 'Desolação de Judá e retorno após sete décadas.', prop: { book: 24, ch: 25, v: 11, lbl: 'Jr 25:11–12; 29:10' }, fulf: { book: 15, ch: 1, v: 1, lbl: 'Ed 1:1; 2Cr 36:21' } },
  { origin: 'AT', purpose: 'judgment', status: 'fulfilled_bible', prophet: 'Ezequiel', target: 'Rei Zedequias', title: 'Zedequias levado à Babilônia sem vê-la', note: 'Nabucodonosor vazou os olhos de Zedequias em Ribla antes de levá-lo.', prop: { book: 26, ch: 12, v: 13, lbl: 'Ez 12:13' }, fulf: { book: 12, ch: 25, v: 7, lbl: '2Rs 25:7' } },
  { origin: 'AT', purpose: 'judgment', status: 'fulfilled_history', prophet: 'Naum / Sofonias', target: 'Nínive (Assíria)', title: 'Destruição total da capital assíria Nínive', note: 'Cumprida em 612 a.C. pela coalizão de babilônios e medos.', prop: { book: 34, ch: 1, v: 14, lbl: 'Na 1:14; 3:7' }, fulf: null },
  { origin: 'AT', purpose: 'judgment', status: 'fulfilled_history', prophet: 'Isaías / Jeremias', target: 'Babilônia', title: 'Queda definitiva da Babilônia pelos medos e persas', note: 'Conquistada por Ciro em 539 a.C. e gradualmente abandonada.', prop: { book: 23, ch: 13, v: 17, lbl: 'Is 13:17–20; Jr 51:37' }, fulf: { book: 27, ch: 5, v: 30, lbl: 'Dn 5:30–31' } },
  { origin: 'AT', purpose: 'judgment', status: 'fulfilled_history', prophet: 'Ezequiel', target: 'Tiro (Fenícia)', title: 'Cerco de Tiro e lançamento de escombros ao mar', note: 'Cercada por Nabucodonosor e depois por Alexandre, o Grande (332 a.C.).', prop: { book: 26, ch: 26, v: 3, lbl: 'Ez 26:3–14' }, fulf: null },
  { origin: 'AT', purpose: 'judgment', status: 'fulfilled_history', prophet: 'Obadias / Ezequiel', target: 'Edom', title: 'Humilhação e desaparecimento de Edom como nação', note: 'Juízo pela traição contra Judá na queda de Jerusalém.', prop: { book: 31, ch: 1, v: 10, lbl: 'Ob 1:10–18; Ez 25:13' }, fulf: null },
  { origin: 'AT', purpose: 'judgment', status: 'fulfilled_history', prophet: 'Ezequiel', target: 'Egito', title: 'Declínio do Egito como superpotência mundial', note: 'Tornar-se-ia o mais humilde dos reinos, sem voltar a dominar nações.', prop: { book: 26, ch: 29, v: 14, lbl: 'Ez 29:14–15' }, fulf: null },
  { origin: 'AT', purpose: 'judgment', status: 'fulfilled_bible', prophet: 'Jonas', target: 'Nínive', title: 'Advertência de 40 dias a Nínive (revogada)', note: 'Profecia condicional: o arrependimento da cidade suspendeu o juízo.', prop: { book: 32, ch: 3, v: 4, lbl: 'Jn 3:4' }, fulf: { book: 32, ch: 3, v: 10, lbl: 'Jn 3:10' } },
  { origin: 'AT', purpose: 'judgment', status: 'fulfilled_history', prophet: 'Daniel', target: 'Impérios Mundiais', title: 'Sucessão dos 4 Impérios (Estátua e 4 Animais)', note: 'Babilônia, Medo-Pérsia, Grécia (Alexandre) e Roma.', prop: { book: 27, ch: 2, v: 31, lbl: 'Dn 2:31–45; 7:1–8' }, fulf: null },

  // ==================== RESTAURAÇÃO E PROMESSA (AT) ====================
  { origin: 'AT', purpose: 'restoration', status: 'fulfilled_bible', prophet: 'Isaías', target: 'Judá / Ciro', title: 'Ciro (chamado pelo nome) autorizaria reconstruir o Templo', note: 'Profetizada cerca de 150 anos antes do decreto de Ciro em 538 a.C.', prop: { book: 23, ch: 44, v: 28, lbl: 'Is 44:28–45:1' }, fulf: { book: 15, ch: 1, v: 1, lbl: 'Ed 1:1–4' } },
  { origin: 'AT', purpose: 'restoration', status: 'fulfilled_bible', prophet: 'Jeremias', target: 'Israel e Judá', title: 'Promessa da Nova Aliança escrita no coração', note: 'Inaugurada por Cristo na Última Ceia e exposta em Hebreus 8.', prop: { book: 24, ch: 31, v: 31, lbl: 'Jr 31:31–34' }, fulf: { book: 58, ch: 8, v: 8, lbl: 'Hb 8:8–13; Lc 22:20' } },
  { origin: 'AT', purpose: 'restoration', status: 'fulfilled_bible', prophet: 'Ezequiel', target: 'Israel', title: 'Novo coração e habitação do Espírito Santo', note: 'Regeneração interior prometida aos crentes da Nova Aliança.', prop: { book: 26, ch: 36, v: 26, lbl: 'Ez 36:26–27' }, fulf: { book: 43, ch: 3, v: 5, lbl: 'Jo 3:5; 2Co 3:3' } },
  { origin: 'AT', purpose: 'restoration', status: 'fulfilled_bible', prophet: 'Joel', target: 'Toda a carne', title: 'Derramamento universal do Espírito Santo', note: 'Citada por Pedro como cumprida no dia de Pentecostes.', prop: { book: 29, ch: 2, v: 28, lbl: 'Jl 2:28–32' }, fulf: { book: 44, ch: 2, v: 16, lbl: 'At 2:16–21' } },
  { origin: 'AT', purpose: 'restoration', status: 'fulfilled_bible', prophet: 'Amós', target: 'Israel e Gentios', title: 'Restauração do Tabernáculo caído de Davi', note: 'Citada por Tiago no Concílio de Jerusalém sobre a inclusão dos gentios.', prop: { book: 30, ch: 9, v: 11, lbl: 'Am 9:11–12' }, fulf: { book: 44, ch: 15, v: 15, lbl: 'At 15:15–17' } },
  { origin: 'AT', purpose: 'restoration', status: 'fulfilled_bible', prophet: 'Ageu', target: 'Zorobabel / Judá', title: 'A glória da segunda casa será maior que a da primeira', note: 'Cumprida pela presença física do próprio Messias no Segundo Templo.', prop: { book: 37, ch: 2, v: 9, lbl: 'Ag 2:9' }, fulf: { book: 42, ch: 2, v: 27, lbl: 'Lc 2:27–32' } },
  { origin: 'AT', purpose: 'restoration', status: 'partial', prophet: 'Isaías', target: 'Israel e Nações', title: 'Paz universal e conversão das nações em Sião', note: 'Inaugurada espiritualmente na Igreja; consumação plena na volta de Cristo.', prop: { book: 23, ch: 2, v: 2, lbl: 'Is 2:2–4; 11:6–9' }, fulf: null },

  // ==================== PROFECIAS NO NOVO TESTAMENTO (JESUS E APÓSTOLOS) ====================
  { origin: 'NT', purpose: 'mission', status: 'fulfilled_bible', prophet: 'João Batista', target: 'Israel', title: 'Jesus batizaria com o Espírito Santo e com fogo', note: 'Cumprida no derramamento do Espírito em Pentecostes.', prop: { book: 40, ch: 3, v: 11, lbl: 'Mt 3:11' }, fulf: { book: 44, ch: 2, v: 3, lbl: 'At 2:3–4' } },
  { origin: 'NT', purpose: 'messianic', status: 'fulfilled_bible', prophet: 'Jesus Cristo', target: 'Discípulos', title: 'Anúncio da própria morte em Jerusalém e ressurreição ao 3º dia', note: 'Predita explicitamente três vezes nos Evangelhos Sinóticos.', prop: { book: 40, ch: 16, v: 21, lbl: 'Mt 16:21; 20:18–19' }, fulf: { book: 40, ch: 28, v: 6, lbl: 'Mt 27–28' } },
  { origin: 'NT', purpose: 'messianic', status: 'fulfilled_bible', prophet: 'Jesus Cristo', target: 'Discípulos', title: 'Traição de Judas Iscariotes', note: 'Jesus identifica o traidor durante a Última Ceia.', prop: { book: 43, ch: 13, v: 21, lbl: 'Jo 13:21–26' }, fulf: { book: 43, ch: 18, v: 2, lbl: 'Jo 18:2–5' } },
  { origin: 'NT', purpose: 'judgment', status: 'fulfilled_bible', prophet: 'Jesus Cristo', target: 'Pedro', title: 'Pedro negaria Jesus três vezes antes do galo cantar', note: 'Cumprida na mesma noite no pátio do sumo sacerdote.', prop: { book: 41, ch: 14, v: 30, lbl: 'Mc 14:30' }, fulf: { book: 41, ch: 14, v: 66, lbl: 'Mc 14:66–72' } },
  { origin: 'NT', purpose: 'mission', status: 'fulfilled_bible', prophet: 'Jesus Cristo', target: 'Pedro', title: 'Tipo de morte (martírio) pelo qual Pedro glorificaria a Deus', note: 'Anúncio de que Pedro seria levado e estenderia as mãos na velhice.', prop: { book: 43, ch: 21, v: 18, lbl: 'Jo 21:18–19' }, fulf: { book: 61, ch: 1, v: 14, lbl: '2Pe 1:14' } },
  { origin: 'NT', purpose: 'mission', status: 'fulfilled_bible', prophet: 'Jesus Cristo', target: 'Apóstolos', title: 'Envio do Consolador (Espírito Santo) e poder para testemunhar', note: 'Cumprida em Jerusalém 10 dias após a Ascensão.', prop: { book: 44, ch: 1, v: 8, lbl: 'At 1:8; Jo 14:16' }, fulf: { book: 44, ch: 2, v: 1, lbl: 'At 2:1–4' } },
  { origin: 'NT', purpose: 'judgment', status: 'fulfilled_history', prophet: 'Jesus Cristo', target: 'Jerusalém / Templo', title: 'Destruição do Templo ("não ficará pedra sobre pedra")', note: 'Cumprida literalmente em 70 d.C. pelas legiões romanas de Tito.', prop: { book: 42, ch: 21, v: 5, lbl: 'Lc 21:5–6,20–24' }, fulf: null },
  { origin: 'NT', purpose: 'mission', status: 'partial', prophet: 'Jesus Cristo', target: 'Igreja', title: 'As portas do Hades não prevalecerão contra a Igreja', note: 'Preservação contínua da Igreja ao longo de todos os séculos.', prop: { book: 40, ch: 16, v: 18, lbl: 'Mt 16:18' }, fulf: null },
  { origin: 'NT', purpose: 'mission', status: 'partial', prophet: 'Jesus Cristo', target: 'Todas as Nações', title: 'Evangelho do Reino pregado a todas as nações antes do fim', note: 'Em cumprimento progressivo desde Pentecostes.', prop: { book: 40, ch: 24, v: 14, lbl: 'Mt 24:14' }, fulf: null },
  { origin: 'NT', purpose: 'judgment', status: 'fulfilled_bible', prophet: 'Ágabo', target: 'Império Romano / Judeia', title: 'Grande fome em todo o mundo romano', note: 'Cumprida nos dias do imperador Cláudio (c. 46 d.C.).', prop: { book: 44, ch: 11, v: 28, lbl: 'At 11:28' }, fulf: { book: 44, ch: 11, v: 29, lbl: 'At 11:28–30' } },
  { origin: 'NT', purpose: 'mission', status: 'fulfilled_bible', prophet: 'Ágabo', target: 'Paulo', title: 'Prisão de Paulo em Jerusalém e entrega aos gentios', note: 'Sinal profético com o cinto de Paulo em Cesareia.', prop: { book: 44, ch: 21, v: 10, lbl: 'At 21:10–11' }, fulf: { book: 44, ch: 21, v: 33, lbl: 'At 21:30–33' } },
  { origin: 'NT', purpose: 'mission', status: 'fulfilled_bible', prophet: 'Paulo', target: 'Tripulantes (276 pessoas)', title: 'Perda do navio, mas nenhuma vida perdida no naufrágio', note: 'Todos chegaram salvos à ilha de Malta.', prop: { book: 44, ch: 27, v: 22, lbl: 'At 27:22–26' }, fulf: { book: 44, ch: 27, v: 44, lbl: 'At 27:44' } },
  { origin: 'NT', purpose: 'judgment', status: 'partial', prophet: 'Paulo / Pedro', target: 'Igrejas', title: 'Surgimento de falsos mestres e apostasia nos últimos tempos', note: 'Advertência pastoral contra desvios doutrinários e escarnecedores.', prop: { book: 54, ch: 4, v: 1, lbl: '1Tm 4:1; 2Tm 3:1; 2Pe 3:3' }, fulf: null },
  { origin: 'NT', purpose: 'restoration', status: 'pending', prophet: 'Paulo', target: 'Israel', title: 'Salvação final de Israel após a plenitude dos gentios', note: 'Mistério escatológico da misericórdia de Deus sobre judeus e gentios.', prop: { book: 45, ch: 11, v: 25, lbl: 'Rm 11:25–27' }, fulf: null },

  // ==================== ESCATOLOGIA / FIM DOS TEMPOS (AT & NT) ====================
  { origin: 'AT', purpose: 'eschatology', status: 'pending', prophet: 'Daniel', target: 'Israel / Humanidade', title: 'Ressurreição dos mortos para vida eterna ou vergonha', note: 'Juízo final e recompensa dos sábios como o resplendor do firmamento.', prop: { book: 27, ch: 12, v: 2, lbl: 'Dn 12:2–3' }, fulf: null },
  { origin: 'AT', purpose: 'eschatology', status: 'pending', prophet: 'Zacarias', target: 'Jerusalém / Nações', title: 'O Senhor reinará sobre toda a terra (Dia do Senhor)', note: 'Pés do Senhor sobre o Monte das Oliveiras e vitória final.', prop: { book: 38, ch: 14, v: 4, lbl: 'Zc 14:4–9' }, fulf: null },
  { origin: 'NT', purpose: 'eschatology', status: 'pending', prophet: 'Jesus Cristo', target: 'Todas as Nações', title: 'Segunda Vinda visível e gloriosa do Filho do Homem', note: 'Virá sobre as nuvens com poder e grande glória.', prop: { book: 40, ch: 24, v: 30, lbl: 'Mt 24:30; At 1:11' }, fulf: null },
  { origin: 'NT', purpose: 'eschatology', status: 'pending', prophet: 'Paulo', target: 'Igreja', title: 'Ressurreição dos mortos em Cristo e transformação dos vivos', note: 'Ao soar da última trombeta, a morte será tragada pela vitória.', prop: { book: 52, ch: 4, v: 16, lbl: '1Ts 4:16–17; 1Co 15:51' }, fulf: null },
  { origin: 'NT', purpose: 'eschatology', status: 'pending', prophet: 'Paulo', target: 'Igreja', title: 'Manifestação e destruição do Homem da Iniquidade', note: 'O Senhor Jesus o destruirá pelo sopro de sua boca na sua vinda.', prop: { book: 53, ch: 2, v: 3, lbl: '2Ts 2:3–8' }, fulf: null },
  { origin: 'NT', purpose: 'eschatology', status: 'pending', prophet: 'Pedro', target: 'Criação / Igreja', title: 'Purificação dos elementos e Novos Céus e Nova Terra', note: 'Onde habita a justiça eterna.', prop: { book: 61, ch: 3, v: 10, lbl: '2Pe 3:10–13' }, fulf: null },
  { origin: 'NT', purpose: 'eschatology', status: 'pending', prophet: 'João (Apocalipse)', target: 'Nações / Babilônia', title: 'Queda da Grande Babilônia e Bodas do Cordeiro', note: 'Triunfo definitivo do Rei dos Reis sobre os poderes rebeldes.', prop: { book: 66, ch: 18, v: 2, lbl: 'Ap 18:2; 19:7–16' }, fulf: null },
  { origin: 'NT', purpose: 'eschatology', status: 'pending', prophet: 'João (Apocalipse)', target: 'Humanidade / Satanás', title: 'Juízo do Grande Trono Branco e derrota final da Morte', note: 'Satanás, a morte e o Hades lançados no lago de fogo.', prop: { book: 66, ch: 20, v: 11, lbl: 'Ap 20:10–15' }, fulf: null },
  { origin: 'NT', purpose: 'eschatology', status: 'pending', prophet: 'João (Apocalipse)', target: 'Povo Redimido', title: 'Nova Jerusalém: Deus habitará com os homens sem dor ou morte', note: 'Consumação final de toda a história bíblica.', prop: { book: 66, ch: 21, v: 1, lbl: 'Ap 21:1–5; 22:1–5' }, fulf: null }
];

export function renderPropheciesTab(containerEl, { onNavigateVerse = null } = {}) {
  if (!containerEl) return;

  let activeOrigin = 'all'; // 'all' | 'AT' | 'NT'
  let activePurpose = 'all';
  let activeStatus = 'all';
  let activeProphet = 'all';
  let activeTarget = 'all';
  let searchQuery = '';

  const allProphets = Array.from(new Set(PROPHECIES_DATA.map((p) => p.prophet))).sort((a, b) => a.localeCompare(b));
  const allTargets = Array.from(new Set(PROPHECIES_DATA.map((p) => p.target))).sort((a, b) => a.localeCompare(b));

  function render() {
    const qNorm = normalizeWordKey(searchQuery);
    const list = PROPHECIES_DATA.filter((p) => {
      if (activeOrigin !== 'all' && p.origin !== activeOrigin) return false;
      if (activePurpose !== 'all' && p.purpose !== activePurpose) return false;
      if (activeStatus !== 'all' && p.status !== activeStatus) return false;
      if (activeProphet !== 'all' && p.prophet !== activeProphet) return false;
      if (activeTarget !== 'all' && p.target !== activeTarget) return false;
      if (qNorm) {
        const hay = normalizeWordKey(`${p.title} ${p.note} ${p.prophet} ${p.target}`);
        if (!hay.includes(qNorm)) return false;
      }
      return true;
    });

    const cntFulfilled = list.filter((p) => p.status === 'fulfilled_bible' || p.status === 'fulfilled_history').length;
    const cntPending = list.filter((p) => p.status === 'pending' || p.status === 'partial').length;

    containerEl.innerHTML = `
      <div class="vs-kpi-grid">
        <div class="vs-kpi-card"><span class="vs-kpi-label">Exibindo</span><span class="vs-kpi-value">${list.length}</span><span class="vs-kpi-sub">de ${PROPHECIES_DATA.length} profecias</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">Cumpridas</span><span class="vs-kpi-value" style="color:#059669;">${cntFulfilled}</span><span class="vs-kpi-sub">na Bíblia ou História</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">Pendentes / Parciais</span><span class="vs-kpi-value" style="color:#7c3aed;">${cntPending}</span><span class="vs-kpi-sub">aguardando consumação</span></div>
      </div>

      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Catálogo de Profecias (AT &amp; NT)</span>
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${activeOrigin === 'all' ? ' is-active' : ''}" data-prop-orig="all" style="padding:3px 9px;font-size:11.5px;">Todas</button>
            <button type="button" class="vs-chip-btn${activeOrigin === 'AT' ? ' is-active' : ''}" data-prop-orig="AT" style="padding:3px 9px;font-size:11.5px;">AT</button>
            <button type="button" class="vs-chip-btn${activeOrigin === 'NT' ? ' is-active' : ''}" data-prop-orig="NT" style="padding:3px 9px;font-size:11.5px;">NT</button>
          </div>
        </div>

        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn${activePurpose === 'all' ? ' is-active' : ''}" data-prop-purp="all" style="padding:3px 9px;font-size:11.5px;">Todas finalidades</button>
          ${Object.entries(PURPOSE_META).map(([k, m]) => `
            <button type="button" class="vs-chip-btn${activePurpose === k ? ' is-active' : ''}" data-prop-purp="${k}" style="padding:3px 9px;font-size:11.5px;">
              ${escapeHtml(m.label)}
            </button>
          `).join('')}
        </div>

        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn${activeStatus === 'all' ? ' is-active' : ''}" data-prop-stat="all" style="padding:3px 9px;font-size:11.2px;">Todos status</button>
          ${Object.entries(STATUS_META).map(([k, m]) => `
            <button type="button" class="vs-chip-btn${activeStatus === k ? ' is-active' : ''}" data-prop-stat="${k}" style="padding:3px 9px;font-size:11.2px;">
              ${escapeHtml(m.label)}
            </button>
          `).join('')}
        </div>

        <div class="vs-controls-grid">
          <select class="vs-select" id="vs-prop-prophet" aria-label="Quem profetizou">
            <option value="all" ${activeProphet === 'all' ? 'selected' : ''}>Quem profetizou: Todos</option>
            ${allProphets.map((pr) => `<option value="${escapeHtml(pr)}" ${activeProphet === pr ? 'selected' : ''}>${escapeHtml(pr)}</option>`).join('')}
          </select>
          <select class="vs-select" id="vs-prop-target" aria-label="Para quem">
            <option value="all" ${activeTarget === 'all' ? 'selected' : ''}>Para quem: Todos</option>
            ${allTargets.map((tg) => `<option value="${escapeHtml(tg)}" ${activeTarget === tg ? 'selected' : ''}>${escapeHtml(tg)}</option>`).join('')}
          </select>
          <input type="text" class="vs-select" id="vs-prop-search" value="${escapeHtml(searchQuery)}" placeholder="Buscar profecia..." />
        </div>
      </section>

      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Resultados (${list.length})</span>
          <span style="font-size:11.5px;color:var(--text-muted);">toque na profecia ou no cumprimento para abrir na Bíblia</span>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:9px;">
          ${list.map((p) => {
            const pm = PURPOSE_META[p.purpose] || PURPOSE_META.messianic;
            const sm = STATUS_META[p.status] || STATUS_META.pending;
            return `
              <article style="padding:11px;border-radius:11px;border:1px solid var(--border,rgba(0,0,0,0.11));border-left:4px solid ${pm.color};background:var(--bg-app,#f7f5f0);display:flex;flex-direction:column;gap:5px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
                  <span style="font-size:10.5px;font-weight:800;text-transform:uppercase;color:${pm.color};">${escapeHtml(p.origin)} • ${escapeHtml(pm.label)}</span>
                  <span style="padding:2px 7px;border-radius:999px;font-size:10px;font-weight:800;color:#fff;background:${sm.color};">${escapeHtml(sm.label)}</span>
                </div>
                <div style="font-size:13.8px;font-weight:800;line-height:1.25;">${escapeHtml(p.title)}</div>
                <div style="font-size:11.5px;color:var(--text-muted);"><strong>Profeta:</strong> ${escapeHtml(p.prophet)} &nbsp;|&nbsp; <strong>Alvo:</strong> ${escapeHtml(p.target)}</div>
                <div style="font-size:12px;color:var(--text-muted);line-height:1.38;">${escapeHtml(p.note)}</div>
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:auto;padding-top:4px;">
                  <button type="button" class="vs-chip-btn" data-prop-jump="${p.prop.book}:${p.prop.ch}:${p.prop.v}" style="padding:3px 8px;font-size:11.2px;">Profecia: ${escapeHtml(p.prop.lbl)}</button>
                  ${p.fulf ? `<span style="font-weight:800;color:var(--text-muted);">&rarr;</span><button type="button" class="vs-chip-btn is-active" data-prop-jump="${p.fulf.book}:${p.fulf.ch}:${p.fulf.v}" style="padding:3px 8px;font-size:11.2px;">Cumpr.: ${escapeHtml(p.fulf.lbl)}</button>` : ''}
                </div>
              </article>
            `;
          }).join('') || '<div style="padding:18px;text-align:center;font-size:12.5px;color:var(--text-muted);">Nenhuma profecia encontrada para esta combinação de filtros.</div>'}
        </div>
      </section>
    `;

    containerEl.querySelectorAll('[data-prop-orig]').forEach((btn) => {
      btn.addEventListener('click', () => { activeOrigin = btn.getAttribute('data-prop-orig') || 'all'; render(); });
    });
    containerEl.querySelectorAll('[data-prop-purp]').forEach((btn) => {
      btn.addEventListener('click', () => { activePurpose = btn.getAttribute('data-prop-purp') || 'all'; render(); });
    });
    containerEl.querySelectorAll('[data-prop-stat]').forEach((btn) => {
      btn.addEventListener('click', () => { activeStatus = btn.getAttribute('data-prop-stat') || 'all'; render(); });
    });
    containerEl.querySelector('#vs-prop-prophet')?.addEventListener('change', (ev) => {
      activeProphet = ev.target.value || 'all'; render();
    });
    containerEl.querySelector('#vs-prop-target')?.addEventListener('change', (ev) => {
      activeTarget = ev.target.value || 'all'; render();
    });
    containerEl.querySelector('#vs-prop-search')?.addEventListener('input', (ev) => {
      searchQuery = ev.target.value || ''; render();
      const inp = containerEl.querySelector('#vs-prop-search');
      if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    });
    containerEl.querySelectorAll('[data-prop-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [book, chapter, verse] = (btn.getAttribute('data-prop-jump') || '').split(':').map(Number);
        if (book > 0 && chapter > 0 && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book, chapter, verse: verse || 1 });
        }
      });
    });
  }

  render();
}

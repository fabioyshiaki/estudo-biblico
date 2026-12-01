import { normalizeWordKey } from '../formats/analytics-service.js';
import { escapeHtml } from './visual-studio-renderers.js';

const NAME_CATEGORIES = [
  { id: 'all', label: 'Todas', color: '#2561a0' },
  { id: 'god', label: 'Deus (AT)', color: '#2563eb' },
  { id: 'christ', label: 'Cristo (NT)', color: '#7c3aed' },
  { id: 'spirit', label: 'Espírito Santo', color: '#0284c7' },
  { id: 'people', label: 'Personagens', color: '#0d9488' },
  { id: 'places', label: 'Lugares', color: '#d97706' },
  { id: 'beings', label: 'Seres Espirituais', color: '#e11d48' }
];

const NAMES_DATA = [
  // DEUS (AT) — Primários
  { cat: 'god', sub: 'Nomes Primários', name: 'Elohim', orig: 'אֱלֹהִים', strong: 'H430', meaning: 'Deus Criador e Todo-Poderoso', note: 'Forma plural de majestade usada desde Gn 1:1 para destacar poder e soberania.', ref: { book: 1, ch: 1, v: 1, lbl: 'Gn 1:1' } },
  { cat: 'god', sub: 'Nomes Primários', name: 'YHWH (Yahweh / SENHOR)', orig: 'יְהוָה', strong: 'H3068', meaning: 'Eu Sou o que Sou (Eterno e Fiel)', note: 'Nome pessoal da Aliança revelado a Moisés na sarça ardente.', ref: { book: 2, ch: 3, v: 14, lbl: 'Êx 3:14–15' } },
  { cat: 'god', sub: 'Nomes Primários', name: 'El Elyon', orig: 'אֵל עֶלְיוֹן', strong: 'H5945', meaning: 'Deus Altíssimo', note: 'Supremacia absoluta de Deus acima de todos os reinos.', ref: { book: 1, ch: 14, v: 18, lbl: 'Gn 14:18–20' } },
  { cat: 'god', sub: 'Nomes Primários', name: 'El Shaddai', orig: 'אֵל שַׁדַּי', strong: 'H7706', meaning: 'Deus Todo-Poderoso / Suficiente', note: 'Associado às promessas patriarcais de proteção e fecundidade.', ref: { book: 1, ch: 17, v: 1, lbl: 'Gn 17:1' } },
  { cat: 'god', sub: 'Nomes Primários', name: 'Adonai', orig: 'אֲדֹנָי', strong: 'H136', meaning: 'Senhor / Mestre Soberano', note: 'Destaca a autoridade e senhorio de Deus sobre o seu povo.', ref: { book: 23, ch: 6, v: 1, lbl: 'Is 6:1' } },
  { cat: 'god', sub: 'Nomes Primários', name: 'El Olam', orig: 'אֵל עוֹלָם', strong: 'H5769', meaning: 'Deus Eterno', note: 'Invocado por Abraão em Berseba destacando a imutabilidade divina.', ref: { book: 1, ch: 21, v: 33, lbl: 'Gn 21:33' } },
  { cat: 'god', sub: 'Nomes Primários', name: 'El Roi', orig: 'אֵל רֳאִי', strong: 'H7210', meaning: 'O Deus que me vê', note: 'Proclamado por Agar no deserto ao experimentar o cuidado pessoal de Deus.', ref: { book: 1, ch: 16, v: 13, lbl: 'Gn 16:13' } },
  { cat: 'god', sub: 'Nomes Primários', name: 'Ancião de Dias (Atiq Yomin)', orig: 'עַתִּיק יוֹמִין', strong: 'H6268', meaning: 'O Eterno Juiz Soberano', note: 'Título aramaico usado em Daniel para a eternidade e santidade de Deus.', ref: { book: 27, ch: 7, v: 9, lbl: 'Dn 7:9' } },

  // DEUS (AT) — Compostos de YHWH
  { cat: 'god', sub: 'Compostos de YHWH', name: 'YHWH Jireh', orig: 'יְהוָה יִרְאֶה', strong: 'H3070', meaning: 'O Senhor Proverá', note: 'Nome dado por Abraão no monte Moriá quando Deus proveu o carneiro.', ref: { book: 1, ch: 22, v: 14, lbl: 'Gn 22:14' } },
  { cat: 'god', sub: 'Compostos de YHWH', name: 'YHWH Rapha', orig: 'יְהוָה רֹפְאֶךָ', strong: 'H7495', meaning: 'O Senhor que Sara', note: 'Revelado nas águas amargas de Mara.', ref: { book: 2, ch: 15, v: 26, lbl: 'Êx 15:26' } },
  { cat: 'god', sub: 'Compostos de YHWH', name: 'YHWH Nissi', orig: 'יְהוָה נִסִּי', strong: 'H3071', meaning: 'O Senhor é a minha Bandeira', note: 'Altar erguido por Moisés após a vitória sobre Amaleque.', ref: { book: 2, ch: 17, v: 15, lbl: 'Êx 17:15' } },
  { cat: 'god', sub: 'Compostos de YHWH', name: 'YHWH Mekaddishkem', orig: 'יְהוָה מְקַדִּשְׁכֶם', strong: 'H6942', meaning: 'O Senhor que vos Santifica', note: 'Deus mesmo separa e consagra o seu povo.', ref: { book: 2, ch: 31, v: 13, lbl: 'Êx 31:13' } },
  { cat: 'god', sub: 'Compostos de YHWH', name: 'YHWH Shalom', orig: 'יְהוָה שָׁלוֹם', strong: 'H3073', meaning: 'O Senhor é Paz', note: 'Altar construído por Gideão em Ofra.', ref: { book: 7, ch: 6, v: 24, lbl: 'Jz 6:24' } },
  { cat: 'god', sub: 'Compostos de YHWH', name: 'YHWH Sabaoth', orig: 'יְהוָה צְבָאוֹת', strong: 'H6635', meaning: 'Senhor dos Exércitos', note: 'Comandante supremo das hostes celestiais.', ref: { book: 9, ch: 1, v: 3, lbl: '1Sm 1:3' } },
  { cat: 'god', sub: 'Compostos de YHWH', name: 'YHWH Rohi', orig: 'יְהוָה רֹעִי', strong: 'H7462', meaning: 'O Senhor é o meu Pastor', note: 'Direção, provisão e cuidado íntimo de Deus.', ref: { book: 19, ch: 23, v: 1, lbl: 'Sl 23:1' } },
  { cat: 'god', sub: 'Compostos de YHWH', name: 'YHWH Tsidkenu', orig: 'יְהוָה צִדְקֵנוּ', strong: 'H3072', meaning: 'O Senhor Justiça Nossa', note: 'Título messiânico do Renovo justo de Davi.', ref: { book: 24, ch: 23, v: 6, lbl: 'Jr 23:6' } },
  { cat: 'god', sub: 'Compostos de YHWH', name: 'YHWH Shammah', orig: 'יְהוָה שָׁמָּה', strong: 'H3074', meaning: 'O Senhor Está Ali', note: 'Nome final da cidade restaurada na visão de Ezequiel.', ref: { book: 26, ch: 48, v: 35, lbl: 'Ez 48:35' } },

  // CRISTO (NT) — Títulos
  { cat: 'christ', sub: 'Títulos Messiânicos e Divinos', name: 'Jesus / Emanuel', orig: 'Ἰησοῦς / עִמָּנוּאֵל', strong: 'G2424', meaning: 'YHWH Salva / Deus Conosco', note: 'Une a missão salvadora (Mt 1:21) à encarnação divina (Mt 1:23).', ref: { book: 40, ch: 1, v: 21, lbl: 'Mt 1:21–23' } },
  { cat: 'christ', sub: 'Títulos Messiânicos e Divinos', name: 'Christos (Messias)', orig: 'Χριστός', strong: 'G5547', meaning: 'O Ungido (Rei, Sacerdote e Profeta)', note: 'Tradução grega de Mashiach.', ref: { book: 40, ch: 16, v: 16, lbl: 'Mt 16:16' } },
  { cat: 'christ', sub: 'Títulos Messiânicos e Divinos', name: 'Logos (Verbo)', orig: 'Λόγος', strong: 'G3056', meaning: 'A Palavra eterna de Deus', note: 'Preexistência divina e agente da criação.', ref: { book: 43, ch: 1, v: 1, lbl: 'Jo 1:1–14' } },
  { cat: 'christ', sub: 'Títulos Messiânicos e Divinos', name: 'Kyrios (Senhor)', orig: 'Κύριος', strong: 'G2962', meaning: 'Senhor Soberano', note: 'Mesmo termo usado na Septuaginta para YHWH.', ref: { book: 50, ch: 2, v: 11, lbl: 'Fp 2:9–11' } },
  { cat: 'christ', sub: 'Títulos Messiânicos e Divinos', name: 'Filho do Homem', orig: 'Υἱὸς τοῦ ἀνθρώπου', strong: 'G5207', meaning: 'O Representante Celestial (Dn 7:13)', note: 'Título favorito de Jesus para si mesmo.', ref: { book: 41, ch: 10, v: 45, lbl: 'Mc 10:45' } },
  { cat: 'christ', sub: 'Títulos Messiânicos e Divinos', name: 'Cordeiro de Deus / Leão de Judá', orig: 'Ἀμνὸς / Λέων', strong: 'G286', meaning: 'Sacrifício perfeito e Rei vencedor', note: 'Combina mansidão redentora (Jo 1:29) e triunfo real (Ap 5:5–6).', ref: { book: 66, ch: 5, v: 5, lbl: 'Ap 5:5–6' } },
  { cat: 'christ', sub: 'Títulos Messiânicos e Divinos', name: 'Alfa e Ômega / Princípio e Fim', orig: 'Τὸ Ἄλφα καὶ τὸ Ὦ', strong: 'G1', meaning: 'Eternidade e soberania total', note: 'Primeiro e último, soberano sobre toda a história.', ref: { book: 66, ch: 22, v: 13, lbl: 'Ap 22:13' } },

  // CRISTO (NT) — 7 Eu Sou
  { cat: 'christ', sub: 'Os 7 "Eu Sou" (João)', name: 'Eu sou o Pão da Vida', orig: 'Ὁ ἄρτος τῆς ζωῆς', strong: 'G740', meaning: 'Sustento espiritual pleno', note: 'Contrasta o maná temporário com a vida eterna.', ref: { book: 43, ch: 6, v: 35, lbl: 'Jo 6:35' } },
  { cat: 'christ', sub: 'Os 7 "Eu Sou" (João)', name: 'Eu sou a Luz do Mundo', orig: 'Τὸ φῶς τοῦ κόσμου', strong: 'G5457', meaning: 'Revelação e direção nas trevas', note: 'Proclamado durante a Festa dos Tabernáculos.', ref: { book: 43, ch: 8, v: 12, lbl: 'Jo 8:12' } },
  { cat: 'christ', sub: 'Os 7 "Eu Sou" (João)', name: 'Eu sou a Porta', orig: 'Ἡ θύρα τῶν προβάτων', strong: 'G2374', meaning: 'Único acesso à salvação', note: 'Proteção e entrada segura para o rebanho.', ref: { book: 43, ch: 10, v: 9, lbl: 'Jo 10:7–9' } },
  { cat: 'christ', sub: 'Os 7 "Eu Sou" (João)', name: 'Eu sou o Bom Pastor', orig: 'Ὁ ποιμὴν ὁ καλός', strong: 'G4166', meaning: 'Cuidado sacrificial pelo rebanho', note: 'Dá a própria vida pelas ovelhas.', ref: { book: 43, ch: 10, v: 11, lbl: 'Jo 10:11' } },
  { cat: 'christ', sub: 'Os 7 "Eu Sou" (João)', name: 'Eu sou a Ressurreição e a Vida', orig: 'Ἡ ἀνάστασις καὶ ἡ ζωή', strong: 'G386', meaning: 'Poder absoluto sobre a morte', note: 'Declarado a Marta antes de ressuscitar Lázaro.', ref: { book: 43, ch: 11, v: 25, lbl: 'Jo 11:25' } },
  { cat: 'christ', sub: 'Os 7 "Eu Sou" (João)', name: 'Eu sou o Caminho, a Verdade e a Vida', orig: 'Ἡ ὁδὸς καὶ ἡ ἀλήθεια', strong: 'G3598', meaning: 'Mediação exclusiva até o Pai', note: 'Resposta consoladora a Tomé no Cenáculo.', ref: { book: 43, ch: 14, v: 6, lbl: 'Jo 14:6' } },
  { cat: 'christ', sub: 'Os 7 "Eu Sou" (João)', name: 'Eu sou a Videira Verdadeira', orig: 'Ἡ ἄμπελος ἡ ἀληθινή', strong: 'G288', meaning: 'Fonte vital de comunhão e fruto', note: 'Permanecer em Cristo produz fruto duradouro.', ref: { book: 43, ch: 15, v: 1, lbl: 'Jo 15:1–5' } },

  // ESPÍRITO SANTO
  { cat: 'spirit', sub: 'Títulos e Funções', name: 'Parakletos (Consolador / Advogado)', orig: 'Παράκλητος', strong: 'G3875', meaning: 'Aquele chamado para estar ao lado', note: 'Auxiliador, intercessor e defensor permanente dos discípulos.', ref: { book: 43, ch: 14, v: 16, lbl: 'Jo 14:16' } },
  { cat: 'spirit', sub: 'Títulos e Funções', name: 'Espírito da Verdade / Espírito de Cristo', orig: 'Πνεῦμα τῆς ἀληθείας', strong: 'G4151', meaning: 'Guia em toda a verdade e presença de Cristo', note: 'Testifica de Cristo e habita em todo crente (Rm 8:9).', ref: { book: 43, ch: 16, v: 13, lbl: 'Jo 16:13' } },
  { cat: 'spirit', sub: 'Títulos e Funções', name: 'Selo e Penhor (Arrabon)', orig: 'Ἀρραβών', strong: 'G728', meaning: 'Garantia antecipada da herança eterna', note: 'Marca de propriedade divina e garantia da redenção final.', ref: { book: 49, ch: 1, v: 13, lbl: 'Ef 1:13–14' } },

  // PERSONAGENS — Nomes alterados por Deus
  { cat: 'people', sub: 'Nomes Alterados por Deus', name: 'Abrão → Abraão', orig: 'אַבְרָם → אַבְרָהָם', strong: 'H85', meaning: 'Pai exaltado → Pai de multidões', note: 'Alterado por Deus ao selar a aliança da circuncisão.', ref: { book: 1, ch: 17, v: 5, lbl: 'Gn 17:5' } },
  { cat: 'people', sub: 'Nomes Alterados por Deus', name: 'Sarai → Sara', orig: 'שָׂרַי → שָׂרָה', strong: 'H8283', meaning: 'Minha princesa → Princesa (mãe de nações)', note: 'Alterado junto com o de Abraão ao anunciar o nascimento de Isaque.', ref: { book: 1, ch: 17, v: 15, lbl: 'Gn 17:15' } },
  { cat: 'people', sub: 'Nomes Alterados por Deus', name: 'Jacó → Israel', orig: 'יַעֲקֹב → יִשְׂרָאֵל', strong: 'H3478', meaning: 'Suplantador → Aquele que luta com Deus', note: 'Recebido após lutar no vau de Jaboque (Peniel).', ref: { book: 1, ch: 32, v: 28, lbl: 'Gn 32:28' } },
  { cat: 'people', sub: 'Nomes Alterados por Deus', name: 'Oseias → Josué', orig: 'הוֹשֵׁעַ → יְהוֹשֻׁעַ', strong: 'H3091', meaning: 'Salvação → YHWH é Salvação', note: 'Moisés alterou o nome do filho de Num antes de enviar os espias.', ref: { book: 4, ch: 13, v: 16, lbl: 'Nm 13:16' } },
  { cat: 'people', sub: 'Nomes Alterados por Deus', name: 'Simão → Pedro / Cefas', orig: 'Σίμων → Πέτρος / Κηφᾶς', strong: 'G4074', meaning: 'Ouvinte → Rocha / Pedra', note: 'Cefas (aramaico) e Pedro (grego) têm o mesmo significado.', ref: { book: 43, ch: 1, v: 42, lbl: 'Jo 1:42' } },

  // PERSONAGENS — Múltiplos Nomes / Nomes de Corte / Apelidos
  { cat: 'people', sub: 'Duplos Nomes e Apelidos', name: 'Benoni → Benjamim', orig: 'בֶּן־אוֹנִי → בִּנְיָמִין', strong: 'H1144', meaning: 'Filho da minha dor → Filho da mão direita', note: 'Raquel o chamou Benoni ao morrer; Jacó o renomeou Benjamim.', ref: { book: 1, ch: 35, v: 18, lbl: 'Gn 35:18' } },
  { cat: 'people', sub: 'Duplos Nomes e Apelidos', name: 'José → Zafenate-Paneia', orig: 'צָפְנַת פַּעְנֵחַ', strong: 'H6847', meaning: 'Nome egípcio dado pelo Faraó', note: 'Recebido ao assumir o governo do Egito ("revelador de segredos" / "Deus fala e vive").', ref: { book: 1, ch: 41, v: 45, lbl: 'Gn 41:45' } },
  { cat: 'people', sub: 'Duplos Nomes e Apelidos', name: 'Reuel / Jetro / Hobabe', orig: 'יִתְרוֹ / רְעוּאֵל', strong: 'H3503', meaning: 'Sogro de Moisés (sacerdote de Midiã)', note: 'Reuel ("amigo de Deus") é seu nome pessoal; Jetro ("excelência") possivelmente título.', ref: { book: 2, ch: 3, v: 1, lbl: 'Êx 2:18; 3:1' } },
  { cat: 'people', sub: 'Duplos Nomes e Apelidos', name: 'Gideão → Jerubaal', orig: 'יְרֻבַּעַל', strong: 'H3378', meaning: 'Contenda Baal contra ele', note: 'Apelido recebido após derrubar o altar de Baal.', ref: { book: 7, ch: 6, v: 32, lbl: 'Jz 6:32' } },
  { cat: 'people', sub: 'Duplos Nomes e Apelidos', name: 'Noemi → Mara', orig: 'נָעֳמִי → מָרָא', strong: 'H4755', meaning: 'Agradável → Amarga', note: 'Noemi pede para ser chamada Mara ao retornar enlutada a Belém.', ref: { book: 8, ch: 1, v: 20, lbl: 'Rt 1:20' } },
  { cat: 'people', sub: 'Duplos Nomes e Apelidos', name: 'Salomão / Jedidias', orig: 'שְׁלֹמֹה / יְדִידְיָהּ', strong: 'H3041', meaning: 'Pacífico / Amado do Senhor', note: 'Jedidias foi o nome dado pelo profeta Natã por amor do Senhor.', ref: { book: 10, ch: 12, v: 25, lbl: '2Sm 12:24–25' } },
  { cat: 'people', sub: 'Duplos Nomes e Apelidos', name: 'Hadassa / Ester', orig: 'הֲדַסָּה / אֶסְתֵּר', strong: 'H1919', meaning: 'Murta (hebraico) / Estrela (persa)', note: 'Nome judaico e nome de corte na Pérsia.', ref: { book: 17, ch: 2, v: 7, lbl: 'Et 2:7' } },
  { cat: 'people', sub: 'Duplos Nomes e Apelidos', name: 'Daniel → Beltessazar', orig: 'דָּנִיֵּאל → בֵּלְטְשַׁאצַּר', strong: 'H1095', meaning: 'Deus é meu juiz → Bel proteja sua vida', note: 'Nome babilônico imposto na corte de Nabucodonosor (com Ananias/Sadraque, Misael/Mesaque e Azarias/Abede-Nego).', ref: { book: 27, ch: 1, v: 7, lbl: 'Dn 1:6–7' } },
  { cat: 'people', sub: 'Duplos Nomes e Apelidos', name: 'Levi / Mateus', orig: 'Λευίς / Ματθαῖος', strong: 'G3156', meaning: 'Unido / Dádiva de Deus', note: 'O coletor de impostos chamado por Jesus para ser apóstolo.', ref: { book: 40, ch: 9, v: 9, lbl: 'Mt 9:9; Mc 2:14' } },
  { cat: 'people', sub: 'Duplos Nomes e Apelidos', name: 'Tiago e João → Boanerges', orig: 'Βοανηργές', strong: 'G993', meaning: 'Filhos do Trovão', note: 'Sobrenome dado por Jesus aos filhos de Zebedeu.', ref: { book: 41, ch: 3, v: 17, lbl: 'Mc 3:17' } },
  { cat: 'people', sub: 'Duplos Nomes e Apelidos', name: 'Tomé / Dídimo', orig: 'Θωμᾶς / Δίδυμος', strong: 'G1324', meaning: 'Gêmeo (aramaico e grego)', note: 'Mesmo significado nos dois idiomas.', ref: { book: 43, ch: 11, v: 16, lbl: 'Jo 11:16' } },
  { cat: 'people', sub: 'Duplos Nomes e Apelidos', name: 'José → Barnabé', orig: 'Βαρνάβας', strong: 'G921', meaning: 'Filho da Consolação / Encorajamento', note: 'Sobrenome dado pelos apóstolos ao levita de Chipre.', ref: { book: 44, ch: 4, v: 36, lbl: 'At 4:36' } },
  { cat: 'people', sub: 'Duplos Nomes e Apelidos', name: 'Tabita / Dorcas', orig: 'Ταβιθά / Δορκάς', strong: 'G1393', meaning: 'Gazela (aramaico e grego)', note: 'Discípula de Jope ressuscitada por Pedro.', ref: { book: 44, ch: 9, v: 36, lbl: 'At 9:36' } },
  { cat: 'people', sub: 'Duplos Nomes e Apelidos', name: 'Saulo / Paulo', orig: 'Σαῦλος / Παῦλος', strong: 'G3972', meaning: 'Pedido (hebraico) / Pequeno (romano)', note: 'Nome judaico e cognome romano usado na missão aos gentios.', ref: { book: 44, ch: 13, v: 9, lbl: 'At 13:9' } },
  { cat: 'people', sub: 'Duplos Nomes e Apelidos', name: 'Silas / Silvano', orig: 'Σίλας / Σιλουανός', strong: 'G4610', meaning: 'Forma abreviada (Atos) e latina (Epístolas)', note: 'Companheiro de Paulo na 2ª viagem missionária.', ref: { book: 44, ch: 15, v: 40, lbl: 'At 15:40; 1Ts 1:1' } },

  // LUGARES
  { cat: 'places', sub: 'Cidades e Montes com Múltiplos Nomes', name: 'Salém / Jebus / Jerusalém / Sião / Ariel', orig: 'יְרוּשָׁלַיִם / צִיּוֹן', strong: 'H3389', meaning: 'Cidade da Paz / Fortaleza de Davi', note: 'Salém (Gn 14:18), Jebus (Jz 19:10), Cidade de Davi (2Sm 5:7), Ariel (Is 29:1).', ref: { book: 10, ch: 5, v: 7, lbl: '2Sm 5:6–7' } },
  { cat: 'places', sub: 'Cidades e Montes com Múltiplos Nomes', name: 'Luz → Betel', orig: 'לוּז → בֵּית־אֵל', strong: 'H1008', meaning: 'Amendoeira → Casa de Deus', note: 'Renomeada por Jacó após o sonho da escada até o céu.', ref: { book: 1, ch: 28, v: 19, lbl: 'Gn 28:19' } },
  { cat: 'places', sub: 'Cidades e Montes com Múltiplos Nomes', name: 'Quiriate-Arba / Hebrom', orig: 'חֶבְרוֹן', strong: 'H2275', meaning: 'Cidade de Arba / Comunhão', note: 'Onde Abraão habitou e Davi reinou inicialmente por 7 anos.', ref: { book: 1, ch: 23, v: 2, lbl: 'Gn 23:2; Js 14:15' } },
  { cat: 'places', sub: 'Cidades e Montes com Múltiplos Nomes', name: 'Efrata / Belém', orig: 'אֶפְרָת / בֵּית לֶחֶם', strong: 'H1035', meaning: 'Frutífera / Casa do Pão', note: 'Cidade natal de Davi e do Messias (Mq 5:2).', ref: { book: 1, ch: 35, v: 19, lbl: 'Gn 35:19; Mq 5:2' } },
  { cat: 'places', sub: 'Cidades e Montes com Múltiplos Nomes', name: 'Sinai / Horebe', orig: 'סִינַי / חֹרֵב', strong: 'H5514', meaning: 'Monte da Aliança / Monte de Deus', note: 'Usados de forma intercambiável em Êxodo e Deuteronômio.', ref: { book: 2, ch: 3, v: 1, lbl: 'Êx 3:1; 19:18' } },
  { cat: 'places', sub: 'Cidades e Montes com Múltiplos Nomes', name: 'Laís / Lesém → Dã', orig: 'לַיִשׁ → דָּן', strong: 'H1835', meaning: 'Fronteira norte de Israel', note: 'Conquistada e renomeada pela tribo de Dã.', ref: { book: 7, ch: 18, v: 29, lbl: 'Jz 18:29' } },
  { cat: 'places', sub: 'Cidades e Montes com Múltiplos Nomes', name: 'Quinerete / Genesaré / Galileia / Tiberíades', orig: 'כִּנֶּרֶת / Γαλιλαία', strong: 'G1056', meaning: 'O lago em forma de harpa no norte de Israel', note: 'Quatro nomes usados no AT e nos Evangelhos para o mesmo mar interior.', ref: { book: 43, ch: 6, v: 1, lbl: 'Nm 34:11; Jo 6:1' } },
  { cat: 'places', sub: 'Cidades e Montes com Múltiplos Nomes', name: 'Mar Salgado / Mar da Arabá / Mar Oriental / Mar Morto', orig: 'יָם הַמֶּלַח', strong: 'H4417', meaning: 'Lago hipersalino no ponto mais baixo da Terra', note: 'Chamado Mar Salgado (Gn 14:3), Mar da Arabá (Dt 3:17) e Mar Oriental (Ez 47:18).', ref: { book: 1, ch: 14, v: 3, lbl: 'Gn 14:3' } },
  { cat: 'places', sub: 'Cidades e Montes com Múltiplos Nomes', name: 'Gólgota / Calvário (Caveira)', orig: 'Γολγοθᾶ / Κρανίον', strong: 'G1115', meaning: 'Lugar da Caveira (aramaico / latim)', note: 'Local da crucificação fora dos muros de Jerusalém.', ref: { book: 43, ch: 19, v: 17, lbl: 'Jo 19:17; Lc 23:33' } },

  // SERES ESPIRITUAIS
  { cat: 'beings', sub: 'O Adversário', name: 'Satanás / Diabo / Antiga Serpente / Dragão', orig: 'שָׂטָן / Διάβολος', strong: 'G4567', meaning: 'Adversário / Caluniador / Acusador', note: 'Apocalipse 12:9 reúne quatro títulos do inimigo num único versículo.', ref: { book: 66, ch: 12, v: 9, lbl: 'Ap 12:9' } },
  { cat: 'beings', sub: 'O Adversário', name: 'Belzebu / Belial / Príncipe deste Mundo', orig: 'Βεελζεβούλ / Βελίαρ', strong: 'G954', meaning: 'Príncipe dos demônios / Iniquidade', note: 'Títulos usados nos Evangelhos e em Paulo (2Co 6:15; Jo 12:31).', ref: { book: 40, ch: 12, v: 24, lbl: 'Mt 12:24; 2Co 6:15' } },
  { cat: 'beings', sub: 'O Adversário', name: 'Abadom / Apoliom', orig: 'אֲבַדּוֹן / Ἀπολλύων', strong: 'G623', meaning: 'Destruidor (hebraico e grego)', note: 'Anjo do abismo mencionado na quinta trombeta.', ref: { book: 66, ch: 9, v: 11, lbl: 'Ap 9:11' } },
  { cat: 'beings', sub: 'Anjos Nomeados', name: 'Miguel (Arcanjo / Grande Príncipe)', orig: 'מִיכָאֵל', strong: 'H4317', meaning: 'Quem é semelhante a Deus?', note: 'Defensor do povo de Deus (Dn 12:1; Jd 9; Ap 12:7).', ref: { book: 66, ch: 12, v: 7, lbl: 'Dn 12:1; Ap 12:7' } },
  { cat: 'beings', sub: 'Anjos Nomeados', name: 'Gabriel', orig: 'גַּבְרִיאֵל', strong: 'H1403', meaning: 'Homem de Deus / Força de Deus', note: 'Mensageiro das visões de Daniel e dos nascimentos de João Batista e Jesus.', ref: { book: 42, ch: 1, v: 19, lbl: 'Dn 8:16; Lc 1:19' } }
];

export function renderNamesTab(containerEl, {
  onNavigateVerse = null,
  onLookupDictionary = null
} = {}) {
  if (!containerEl) return;

  let activeCat = 'all';
  let activeSub = 'all';
  let searchQuery = '';

  function render() {
    const subsForCat = activeCat === 'all'
      ? []
      : Array.from(new Set(NAMES_DATA.filter((n) => n.cat === activeCat).map((n) => n.sub)));

    if (activeSub !== 'all' && !subsForCat.includes(activeSub)) activeSub = 'all';

    const qNorm = normalizeWordKey(searchQuery);
    const filtered = NAMES_DATA.filter((n) => {
      if (activeCat !== 'all' && n.cat !== activeCat) return false;
      if (activeSub !== 'all' && n.sub !== activeSub) return false;
      if (qNorm) {
        const hay = normalizeWordKey(`${n.name} ${n.meaning} ${n.note} ${n.sub} ${n.strong}`);
        if (!hay.includes(qNorm)) return false;
      }
      return true;
    });

    const catMap = new Map(NAME_CATEGORIES.map((c) => [c.id, c]));

    containerEl.innerHTML = `
      <section class="vs-card">
        <div class="vs-card-title">Nomes, Títulos e Renomeações na Bíblia (${NAMES_DATA.length})</div>
        <div class="vs-seg-row">
          ${NAME_CATEGORIES.map((c) => {
            const cnt = c.id === 'all' ? NAMES_DATA.length : NAMES_DATA.filter((x) => x.cat === c.id).length;
            return `<button type="button" class="vs-chip-btn${activeCat === c.id ? ' is-active' : ''}" data-name-cat="${c.id}" style="padding:4px 10px;font-size:11.8px;">${escapeHtml(c.label)} (${cnt})</button>`;
          }).join('')}
        </div>
        ${subsForCat.length > 1 ? `
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${activeSub === 'all' ? ' is-active' : ''}" data-name-sub="all" style="padding:3px 9px;font-size:11.2px;">Todas subcategorias</button>
            ${subsForCat.map((s) => `<button type="button" class="vs-chip-btn${activeSub === s ? ' is-active' : ''}" data-name-sub="${escapeHtml(s)}" style="padding:3px 9px;font-size:11.2px;">${escapeHtml(s)}</button>`).join('')}
          </div>
        ` : ''}
        <div class="vs-controls-grid">
          <input type="text" class="vs-select" id="vs-name-search" value="${escapeHtml(searchQuery)}" placeholder="Buscar nome, título, cidade, personagem ou Strong..." />
        </div>
      </section>

      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Exibindo ${filtered.length} registro(s)</span>
          <span style="font-size:11.5px;color:var(--text-muted);">toque na referência ou no Strong para consultar</span>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(265px,1fr));gap:9px;">
          ${filtered.map((item) => {
            const cat = catMap.get(item.cat) || NAME_CATEGORIES[0];
            return `
              <article style="padding:11px;border-radius:11px;border:1px solid var(--border,rgba(0,0,0,0.11));border-top:3px solid ${cat.color};background:var(--bg-app,#f7f5f0);display:flex;flex-direction:column;gap:5px;">
                <span style="font-size:10.5px;font-weight:800;text-transform:uppercase;color:${cat.color};">${escapeHtml(cat.label)} • ${escapeHtml(item.sub)}</span>
                <div style="display:flex;align-items:baseline;justify-content:space-between;gap:6px;flex-wrap:wrap;">
                  <strong style="font-size:14px;">${escapeHtml(item.name)}</strong>
                  <span style="font-size:12.5px;font-weight:700;opacity:0.82;">${escapeHtml(item.orig)}</span>
                </div>
                <div style="font-size:12.3px;font-weight:700;">${escapeHtml(item.meaning)}</div>
                <div style="font-size:12px;color:var(--text-muted);line-height:1.38;">${escapeHtml(item.note)}</div>
                <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:auto;padding-top:4px;">
                  <button type="button" class="vs-chip-btn is-active" data-name-jump="${item.ref.book}:${item.ref.ch}:${item.ref.v}" style="padding:3px 8px;font-size:11.2px;">
                    &#128214; ${escapeHtml(item.ref.lbl)}
                  </button>
                  ${item.strong ? `<button type="button" class="vs-chip-btn" data-name-strong="${escapeHtml(item.strong)}" style="padding:3px 8px;font-size:11.2px;">&#128292; ${escapeHtml(item.strong)}</button>` : ''}
                </div>
              </article>
            `;
          }).join('') || '<div style="padding:18px;text-align:center;font-size:12.5px;color:var(--text-muted);">Nenhum nome encontrado para este filtro.</div>'}
        </div>
      </section>
    `;

    containerEl.querySelectorAll('[data-name-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCat = btn.getAttribute('data-name-cat') || 'all';
        activeSub = 'all';
        render();
      });
    });

    containerEl.querySelectorAll('[data-name-sub]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeSub = btn.getAttribute('data-name-sub') || 'all';
        render();
      });
    });

    containerEl.querySelector('#vs-name-search')?.addEventListener('input', (ev) => {
      searchQuery = ev.target.value || '';
      render();
      const inp = containerEl.querySelector('#vs-name-search');
      if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    });

    containerEl.querySelectorAll('[data-name-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [book, chapter, verse] = (btn.getAttribute('data-name-jump') || '').split(':').map(Number);
        if (book > 0 && chapter > 0 && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book, chapter, verse: verse || 1 });
        }
      });
    });

    containerEl.querySelectorAll('[data-name-strong]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const code = btn.getAttribute('data-name-strong') || '';
        if (code && typeof onLookupDictionary === 'function') {
          onLookupDictionary(code, { moduleHint: 'strong' });
        }
      });
    });
  }

  render();
}

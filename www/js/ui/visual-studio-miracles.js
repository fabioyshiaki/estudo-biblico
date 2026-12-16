import { getBookName } from '../core/canon.js';
import {
  CANON_BOOK_GROUPS,
  getBookGroupById,
  normalizeWordKey
} from '../formats/analytics-service.js';
import { escapeHtml } from './visual-studio-renderers.js';
import { renderInlinePassageBox } from './inline-passage-preview.js';

const MIRACLE_DOMAINS = [
  { id: 'all', label: 'Todos os domínios', color: '#2561a0' },
  { id: 'healing', label: 'Cura Física', color: '#0d9488' },
  { id: 'nature', label: 'Natureza & Provisão', color: '#2563eb' },
  { id: 'deliverance', label: 'Libertação & Juízo', color: '#7c3aed' },
  { id: 'resurrection', label: 'Ressurreição', color: '#e11d48' }
];

const PERFORMERS = [
  'Todos',
  'Jesus Cristo',
  'Deus Diretamente',
  'Moisés / Arão',
  'Josué',
  'Elias',
  'Eliseu',
  'Pedro',
  'Paulo',
  'Outros'
];

const MIRACLES_DATA = [
  // ANTIGO TESTAMENTO
  { domain: 'nature', performer: 'Deus Diretamente', title: 'O Dilúvio universal e preservação na Arca', place: 'Terra / Ararate', refs: [{ book: 1, ch: 7, v: 11, lbl: 'Gn 7:11–24' }] },
  { domain: 'deliverance', performer: 'Deus Diretamente', title: 'Destruição de Sodoma e Gomorra', place: 'Vale de Sidim', refs: [{ book: 1, ch: 19, v: 24, lbl: 'Gn 19:24–25' }] },
  { domain: 'nature', performer: 'Deus Diretamente', title: 'A sarça que ardia sem se consumir', place: 'Monte Horebe', refs: [{ book: 2, ch: 3, v: 2, lbl: 'Êx 3:2–4' }] },
  { domain: 'deliverance', performer: 'Moisés / Arão', title: 'As 10 Pragas sobre o Egito', place: 'Egito', refs: [{ book: 2, ch: 7, v: 20, lbl: 'Êx 7–12' }] },
  { domain: 'nature', performer: 'Moisés / Arão', title: 'Abertura do Mar Vermelho', place: 'Mar Vermelho', refs: [{ book: 2, ch: 14, v: 21, lbl: 'Êx 14:21–29' }] },
  { domain: 'nature', performer: 'Moisés / Arão', title: 'Águas amargas de Mara tornadas doces', place: 'Mara', refs: [{ book: 2, ch: 15, v: 23, lbl: 'Êx 15:23–25' }] },
  { domain: 'nature', performer: 'Moisés / Arão', title: 'Maná diário e codornizes no deserto', place: 'Deserto de Sim', refs: [{ book: 2, ch: 16, v: 13, lbl: 'Êx 16:13–35' }] },
  { domain: 'nature', performer: 'Moisés / Arão', title: 'Água brotando da rocha (Horebe e Cades)', place: 'Refidim / Cades', refs: [{ book: 2, ch: 17, v: 6, lbl: 'Êx 17:6' }, { book: 4, ch: 20, v: 11, lbl: 'Nm 20:11' }] },
  { domain: 'healing', performer: 'Moisés / Arão', title: 'Cura pela serpente de bronze', place: 'Deserto de Edom', refs: [{ book: 4, ch: 21, v: 8, lbl: 'Nm 21:8–9' }] },
  { domain: 'nature', performer: 'Moisés / Arão', title: 'Vara de Arão que floresceu e deu amêndoas', place: 'Tabernáculo', refs: [{ book: 4, ch: 17, v: 8, lbl: 'Nm 17:8' }] },
  { domain: 'nature', performer: 'Deus Diretamente', title: 'Jumenta de Balaão fala com voz humana', place: 'Moabe', refs: [{ book: 4, ch: 22, v: 28, lbl: 'Nm 22:28–30' }] },
  { domain: 'nature', performer: 'Josué', title: 'Travessia do rio Jordão a pé enxuto', place: 'Rio Jordão', refs: [{ book: 6, ch: 3, v: 14, lbl: 'Js 3:14–17' }] },
  { domain: 'deliverance', performer: 'Josué', title: 'Queda dos muros de Jericó', place: 'Jericó', refs: [{ book: 6, ch: 6, v: 20, lbl: 'Js 6:20' }] },
  { domain: 'nature', performer: 'Josué', title: 'O sol e a lua se detêm em Gibeom', place: 'Gibeom / Aijalom', refs: [{ book: 6, ch: 10, v: 12, lbl: 'Js 10:12–14' }] },
  { domain: 'nature', performer: 'Outros', title: 'Sinal do velo de lã de Gideão', place: 'Ofra', refs: [{ book: 7, ch: 6, v: 36, lbl: 'Jz 6:36–40' }] },
  { domain: 'deliverance', performer: 'Outros', title: 'Força sobrenatural de Sansão e fonte em Leí', place: 'Filisteia / Leí', refs: [{ book: 7, ch: 15, v: 15, lbl: 'Jz 15:15–19' }] },
  { domain: 'nature', performer: 'Elias', title: 'Seca de 3 anos e meio e corvos no ribeiro', place: 'Querite / Israel', refs: [{ book: 11, ch: 17, v: 1, lbl: '1Rs 17:1–6' }] },
  { domain: 'nature', performer: 'Elias', title: 'Farinha e azeite inesgotáveis em Sarepta', place: 'Sarepta', refs: [{ book: 11, ch: 17, v: 14, lbl: '1Rs 17:14–16' }] },
  { domain: 'resurrection', performer: 'Elias', title: 'Ressurreição do filho da viúva de Sarepta', place: 'Sarepta', refs: [{ book: 11, ch: 17, v: 21, lbl: '1Rs 17:21–23' }] },
  { domain: 'nature', performer: 'Elias', title: 'Fogo do céu consome o holocausto e fim da seca', place: 'Monte Carmelo', refs: [{ book: 11, ch: 18, v: 38, lbl: '1Rs 18:38–45' }] },
  { domain: 'nature', performer: 'Elias', title: 'Divisão das águas do Jordão e arrebatamento', place: 'Rio Jordão', refs: [{ book: 12, ch: 2, v: 8, lbl: '2Rs 2:8–11' }] },
  { domain: 'nature', performer: 'Eliseu', title: 'Águas de Jericó purificadas com sal', place: 'Jericó', refs: [{ book: 12, ch: 2, v: 21, lbl: '2Rs 2:21–22' }] },
  { domain: 'nature', performer: 'Eliseu', title: 'Multiplicação do azeite da viúva do profeta', place: 'Israel', refs: [{ book: 12, ch: 4, v: 3, lbl: '2Rs 4:3–7' }] },
  { domain: 'resurrection', performer: 'Eliseu', title: 'Ressurreição do filho da sunamita', place: 'Suném', refs: [{ book: 12, ch: 4, v: 32, lbl: '2Rs 4:32–35' }] },
  { domain: 'nature', performer: 'Eliseu', title: 'Caldo envenenado purificado e 20 pães multiplicados', place: 'Gilgal', refs: [{ book: 12, ch: 4, v: 38, lbl: '2Rs 4:38–44' }] },
  { domain: 'healing', performer: 'Eliseu', title: 'Cura da lepra de Naamã no rio Jordão', place: 'Rio Jordão', refs: [{ book: 12, ch: 5, v: 14, lbl: '2Rs 5:14' }] },
  { domain: 'nature', performer: 'Eliseu', title: 'Ferro do machado flutua na água', place: 'Rio Jordão', refs: [{ book: 12, ch: 6, v: 6, lbl: '2Rs 6:6' }] },
  { domain: 'deliverance', performer: 'Eliseu', title: 'Exército sírio ferido de cegueira em Dotã', place: 'Dotã / Samaria', refs: [{ book: 12, ch: 6, v: 18, lbl: '2Rs 6:18–20' }] },
  { domain: 'resurrection', performer: 'Eliseu', title: 'Homem morto ressuscita ao tocar os ossos de Eliseu', place: 'Sepultura de Eliseu', refs: [{ book: 12, ch: 13, v: 21, lbl: '2Rs 13:21' }] },
  { domain: 'deliverance', performer: 'Deus Diretamente', title: 'Anjo fere 185 mil soldados de Senaqueribe', place: 'Jerusalém', refs: [{ book: 12, ch: 19, v: 35, lbl: '2Rs 19:35' }, { book: 23, ch: 37, v: 36, lbl: 'Is 37:36' }] },
  { domain: 'nature', performer: 'Outros', title: 'Sombra do relógio de Acaz retrocede 10 graus', place: 'Jerusalém', refs: [{ book: 12, ch: 20, v: 11, lbl: '2Rs 20:11' }, { book: 23, ch: 38, v: 8, lbl: 'Is 38:8' }] },
  { domain: 'deliverance', performer: 'Deus Diretamente', title: 'Sadraque, Mesaque e Abede-Nego ilesos na fornalha', place: 'Babilônia', refs: [{ book: 27, ch: 3, v: 24, lbl: 'Dn 3:24–27' }] },
  { domain: 'deliverance', performer: 'Deus Diretamente', title: 'Daniel preservado na cova dos leões', place: 'Babilônia', refs: [{ book: 27, ch: 6, v: 22, lbl: 'Dn 6:22' }] },
  { domain: 'nature', performer: 'Deus Diretamente', title: 'Jonas preservado 3 dias no grande peixe', place: 'Mar Mediterrâneo', refs: [{ book: 32, ch: 1, v: 17, lbl: 'Jn 1:17–2:10' }] },

  // EVANGELHOS — MILAGRES DE JESUS
  { domain: 'nature', performer: 'Jesus Cristo', title: 'Água transformada em vinho', place: 'Caná da Galileia', refs: [{ book: 43, ch: 2, v: 1, lbl: 'Jo 2:1–11' }] },
  { domain: 'nature', performer: 'Jesus Cristo', title: 'Primeira pesca maravilhosa', place: 'Mar da Galileia', refs: [{ book: 42, ch: 5, v: 1, lbl: 'Lc 5:1–11' }] },
  { domain: 'nature', performer: 'Jesus Cristo', title: 'Tempestade acalmada no mar', place: 'Mar da Galileia', refs: [{ book: 40, ch: 8, v: 23, lbl: 'Mt 8:23–27' }, { book: 41, ch: 4, v: 35, lbl: 'Mc 4:35–41' }, { book: 42, ch: 8, v: 22, lbl: 'Lc 8:22–25' }] },
  { domain: 'nature', performer: 'Jesus Cristo', title: 'Multiplicação dos 5 pães e 2 peixes (5 mil)', place: 'Betsaida', refs: [{ book: 40, ch: 14, v: 13, lbl: 'Mt 14:13–21' }, { book: 41, ch: 6, v: 30, lbl: 'Mc 6:30–44' }, { book: 42, ch: 9, v: 10, lbl: 'Lc 9:10–17' }, { book: 43, ch: 6, v: 1, lbl: 'Jo 6:1–14' }] },
  { domain: 'nature', performer: 'Jesus Cristo', title: 'Jesus anda sobre as águas', place: 'Mar da Galileia', refs: [{ book: 40, ch: 14, v: 22, lbl: 'Mt 14:22–33' }, { book: 41, ch: 6, v: 45, lbl: 'Mc 6:45–52' }, { book: 43, ch: 6, v: 16, lbl: 'Jo 6:16–21' }] },
  { domain: 'nature', performer: 'Jesus Cristo', title: 'Multiplicação dos 7 pães (4 mil)', place: 'Decápolis', refs: [{ book: 40, ch: 15, v: 32, lbl: 'Mt 15:32–39' }, { book: 41, ch: 8, v: 1, lbl: 'Mc 8:1–9' }] },
  { domain: 'nature', performer: 'Jesus Cristo', title: 'Moeda do imposto na boca do peixe', place: 'Cafarnaum', refs: [{ book: 40, ch: 17, v: 24, lbl: 'Mt 17:24–27' }] },
  { domain: 'nature', performer: 'Jesus Cristo', title: 'Figueira sem frutos seca imediatamente', place: 'Betânia / Jerusalém', refs: [{ book: 40, ch: 21, v: 18, lbl: 'Mt 21:18–22' }, { book: 41, ch: 11, v: 12, lbl: 'Mc 11:12–14' }] },
  { domain: 'nature', performer: 'Jesus Cristo', title: 'Segunda pesca maravilhosa (153 peixes)', place: 'Mar de Tiberíades', refs: [{ book: 43, ch: 21, v: 1, lbl: 'Jo 21:1–11' }] },

  { domain: 'healing', performer: 'Jesus Cristo', title: 'Cura à distância do filho do oficial do rei', place: 'Caná / Cafarnaum', refs: [{ book: 43, ch: 4, v: 46, lbl: 'Jo 4:46–54' }] },
  { domain: 'healing', performer: 'Jesus Cristo', title: 'Cura da sogra de Pedro (febre)', place: 'Cafarnaum', refs: [{ book: 40, ch: 8, v: 14, lbl: 'Mt 8:14–15' }, { book: 41, ch: 1, v: 29, lbl: 'Mc 1:29–31' }, { book: 42, ch: 4, v: 38, lbl: 'Lc 4:38–39' }] },
  { domain: 'healing', performer: 'Jesus Cristo', title: 'Purificação de um leproso', place: 'Galileia', refs: [{ book: 40, ch: 8, v: 2, lbl: 'Mt 8:2–4' }, { book: 41, ch: 1, v: 40, lbl: 'Mc 1:40–45' }, { book: 42, ch: 5, v: 12, lbl: 'Lc 5:12–16' }] },
  { domain: 'healing', performer: 'Jesus Cristo', title: 'Paralítico descido pelo telhado', place: 'Cafarnaum', refs: [{ book: 40, ch: 9, v: 2, lbl: 'Mt 9:2–8' }, { book: 41, ch: 2, v: 1, lbl: 'Mc 2:1–12' }, { book: 42, ch: 5, v: 17, lbl: 'Lc 5:17–26' }] },
  { domain: 'healing', performer: 'Jesus Cristo', title: 'Paralítico no tanque de Betesda (38 anos)', place: 'Jerusalém', refs: [{ book: 43, ch: 5, v: 1, lbl: 'Jo 5:1–15' }] },
  { domain: 'healing', performer: 'Jesus Cristo', title: 'Homem da mão ressequida no sábado', place: 'Galileia', refs: [{ book: 40, ch: 12, v: 9, lbl: 'Mt 12:9–14' }, { book: 41, ch: 3, v: 1, lbl: 'Mc 3:1–6' }, { book: 42, ch: 6, v: 6, lbl: 'Lc 6:6–11' }] },
  { domain: 'healing', performer: 'Jesus Cristo', title: 'Servo do centurião romano', place: 'Cafarnaum', refs: [{ book: 40, ch: 8, v: 5, lbl: 'Mt 8:5–13' }, { book: 42, ch: 7, v: 1, lbl: 'Lc 7:1–10' }] },
  { domain: 'healing', performer: 'Jesus Cristo', title: 'Mulher com fluxo de sangue (12 anos)', place: 'Cafarnaum', refs: [{ book: 40, ch: 9, v: 20, lbl: 'Mt 9:20–22' }, { book: 41, ch: 5, v: 25, lbl: 'Mc 5:25–34' }, { book: 42, ch: 8, v: 43, lbl: 'Lc 8:43–48' }] },
  { domain: 'healing', performer: 'Jesus Cristo', title: 'Dois cegos na Galileia', place: 'Cafarnaum', refs: [{ book: 40, ch: 9, v: 27, lbl: 'Mt 9:27–31' }] },
  { domain: 'healing', performer: 'Jesus Cristo', title: 'Surdo e gago em Decápolis ("Efatá")', place: 'Decápolis', refs: [{ book: 41, ch: 7, v: 31, lbl: 'Mc 7:31–37' }] },
  { domain: 'healing', performer: 'Jesus Cristo', title: 'Cego de Betsaida (cura em duas etapas)', place: 'Betsaida', refs: [{ book: 41, ch: 8, v: 22, lbl: 'Mc 8:22–26' }] },
  { domain: 'healing', performer: 'Jesus Cristo', title: 'Cego de nascença (tanque de Siloé)', place: 'Jerusalém', refs: [{ book: 43, ch: 9, v: 1, lbl: 'Jo 9:1–41' }] },
  { domain: 'healing', performer: 'Jesus Cristo', title: 'Mulher encurvada há 18 anos', place: 'Sinagoga (Pereia/Judeia)', refs: [{ book: 42, ch: 13, v: 10, lbl: 'Lc 13:10–17' }] },
  { domain: 'healing', performer: 'Jesus Cristo', title: 'Homem hidrópico na casa do fariseu', place: 'Pereia', refs: [{ book: 42, ch: 14, v: 1, lbl: 'Lc 14:1–6' }] },
  { domain: 'healing', performer: 'Jesus Cristo', title: 'Dez leprosos (um samaritano agradece)', place: 'Samaria / Galileia', refs: [{ book: 42, ch: 17, v: 11, lbl: 'Lc 17:11–19' }] },
  { domain: 'healing', performer: 'Jesus Cristo', title: 'Cego Bartimeu (e outro cego) em Jericó', place: 'Jericó', refs: [{ book: 40, ch: 20, v: 29, lbl: 'Mt 20:29–34' }, { book: 41, ch: 10, v: 46, lbl: 'Mc 10:46–52' }, { book: 42, ch: 18, v: 35, lbl: 'Lc 18:35–43' }] },
  { domain: 'healing', performer: 'Jesus Cristo', title: 'Orelha de Malco restaurada na prisão', place: 'Getsêmani', refs: [{ book: 42, ch: 22, v: 50, lbl: 'Lc 22:50–51' }] },

  { domain: 'deliverance', performer: 'Jesus Cristo', title: 'Homem com espírito imundo na sinagoga', place: 'Cafarnaum', refs: [{ book: 41, ch: 1, v: 23, lbl: 'Mc 1:23–28' }, { book: 42, ch: 4, v: 33, lbl: 'Lc 4:33–37' }] },
  { domain: 'deliverance', performer: 'Jesus Cristo', title: 'Endemoninhado gadareno (Legião)', place: 'Gadara / Gerasa', refs: [{ book: 40, ch: 8, v: 28, lbl: 'Mt 8:28–34' }, { book: 41, ch: 5, v: 1, lbl: 'Mc 5:1–20' }, { book: 42, ch: 8, v: 26, lbl: 'Lc 8:26–39' }] },
  { domain: 'deliverance', performer: 'Jesus Cristo', title: 'Mudo endemoninhado liberto', place: 'Cafarnaum', refs: [{ book: 40, ch: 9, v: 32, lbl: 'Mt 9:32–33' }] },
  { domain: 'deliverance', performer: 'Jesus Cristo', title: 'Endemoninhado cego e mudo', place: 'Galileia', refs: [{ book: 40, ch: 12, v: 22, lbl: 'Mt 12:22–23' }, { book: 42, ch: 11, v: 14, lbl: 'Lc 11:14' }] },
  { domain: 'deliverance', performer: 'Jesus Cristo', title: 'Filha da mulher siro-fenícia (cananeia)', place: 'Tiro e Sidom', refs: [{ book: 40, ch: 15, v: 21, lbl: 'Mt 15:21–28' }, { book: 41, ch: 7, v: 24, lbl: 'Mc 7:24–30' }] },
  { domain: 'deliverance', performer: 'Jesus Cristo', title: 'Menino com espírito mudo (pós-Transfiguração)', place: 'Monte Hermom / Galileia', refs: [{ book: 40, ch: 17, v: 14, lbl: 'Mt 17:14–21' }, { book: 41, ch: 9, v: 14, lbl: 'Mc 9:14–29' }, { book: 42, ch: 9, v: 37, lbl: 'Lc 9:37–43' }] },
  { domain: 'deliverance', performer: 'Jesus Cristo', title: 'Libertação de Maria Madalena (sete demônios)', place: 'Galileia', refs: [{ book: 42, ch: 8, v: 2, lbl: 'Lc 8:2' }, { book: 41, ch: 16, v: 9, lbl: 'Mc 16:9' }] },

  { domain: 'resurrection', performer: 'Jesus Cristo', title: 'Filho da viúva de Naim', place: 'Naim', refs: [{ book: 42, ch: 7, v: 11, lbl: 'Lc 7:11–17' }] },
  { domain: 'resurrection', performer: 'Jesus Cristo', title: 'Filha de Jairo ("Talita cumi")', place: 'Cafarnaum', refs: [{ book: 40, ch: 9, v: 18, lbl: 'Mt 9:18–26' }, { book: 41, ch: 5, v: 21, lbl: 'Mc 5:21–43' }, { book: 42, ch: 8, v: 40, lbl: 'Lc 8:40–56' }] },
  { domain: 'resurrection', performer: 'Jesus Cristo', title: 'Lázaro (quatro dias no sepulcro)', place: 'Betânia', refs: [{ book: 43, ch: 11, v: 1, lbl: 'Jo 11:1–44' }] },

  // ATOS DOS APÓSTOLOS
  { domain: 'healing', performer: 'Pedro', title: 'Coxo de nascença curado na Porta Formosa', place: 'Templo de Jerusalém', refs: [{ book: 44, ch: 3, v: 1, lbl: 'At 3:1–10' }] },
  { domain: 'deliverance', performer: 'Pedro', title: 'Juízo imediato sobre Ananias e Safira', place: 'Jerusalém', refs: [{ book: 44, ch: 5, v: 1, lbl: 'At 5:1–11' }] },
  { domain: 'healing', performer: 'Pedro', title: 'Enfermos curados até pela sombra de Pedro', place: 'Jerusalém', refs: [{ book: 44, ch: 5, v: 15, lbl: 'At 5:15–16' }] },
  { domain: 'healing', performer: 'Outros', title: 'Sinais e libertações por Filipe em Samaria', place: 'Samaria', refs: [{ book: 44, ch: 8, v: 6, lbl: 'At 8:6–8' }] },
  { domain: 'healing', performer: 'Outros', title: 'Ananias restaura a visão de Saulo', place: 'Damasco', refs: [{ book: 44, ch: 9, v: 17, lbl: 'At 9:17–18' }] },
  { domain: 'healing', performer: 'Pedro', title: 'Cura do paralítico Eneias (8 anos acamado)', place: 'Lida', refs: [{ book: 44, ch: 9, v: 32, lbl: 'At 9:32–35' }] },
  { domain: 'resurrection', performer: 'Pedro', title: 'Ressurreição de Tabita (Dorcas)', place: 'Jope', refs: [{ book: 44, ch: 9, v: 36, lbl: 'At 9:36–42' }] },
  { domain: 'deliverance', performer: 'Deus Diretamente', title: 'Anjo liberta Pedro da prisão de Herodes', place: 'Jerusalém', refs: [{ book: 44, ch: 12, v: 6, lbl: 'At 12:6–11' }] },
  { domain: 'deliverance', performer: 'Paulo', title: 'Cegueira temporária sobre o mago Elimas', place: 'Pafos (Chipre)', refs: [{ book: 44, ch: 13, v: 8, lbl: 'At 13:8–12' }] },
  { domain: 'healing', performer: 'Paulo', title: 'Coxo de nascença curado em Listra', place: 'Listra', refs: [{ book: 44, ch: 14, v: 8, lbl: 'At 14:8–10' }] },
  { domain: 'deliverance', performer: 'Paulo', title: 'Jovem com espírito de adivinhação liberta', place: 'Filipos', refs: [{ book: 44, ch: 16, v: 16, lbl: 'At 16:16–18' }] },
  { domain: 'deliverance', performer: 'Deus Diretamente', title: 'Terremoto abre as portas da prisão de Paulo e Silas', place: 'Filipos', refs: [{ book: 44, ch: 16, v: 25, lbl: 'At 16:25–28' }] },
  { domain: 'healing', performer: 'Paulo', title: 'Milagres extraordinários por lenços e aventais', place: 'Éfeso', refs: [{ book: 44, ch: 19, v: 11, lbl: 'At 19:11–12' }] },
  { domain: 'resurrection', performer: 'Paulo', title: 'Ressurreição do jovem Êutico', place: 'Trôade', refs: [{ book: 44, ch: 20, v: 9, lbl: 'At 20:9–12' }] },
  { domain: 'deliverance', performer: 'Paulo', title: 'Paulo ileso após picada de víbora venenosa', place: 'Ilha de Malta', refs: [{ book: 44, ch: 28, v: 3, lbl: 'At 28:3–6' }] },
  { domain: 'healing', performer: 'Paulo', title: 'Cura do pai de Públio e enfermos da ilha', place: 'Ilha de Malta', refs: [{ book: 44, ch: 28, v: 8, lbl: 'At 28:8–9' }] }
];

function buildGroupOptgroupsHtml(selectedId) {
  const byCat = new Map();
  for (const g of CANON_BOOK_GROUPS) {
    if (!byCat.has(g.category)) byCat.set(g.category, []);
    byCat.get(g.category).push(g);
  }
  return Array.from(byCat.entries()).map(([cat, list]) => `
    <optgroup label="${escapeHtml(cat)}">
      ${list.map((g) => `<option value="${escapeHtml(g.id)}" ${g.id === selectedId ? 'selected' : ''}>${escapeHtml(g.label)}</option>`).join('')}
    </optgroup>
  `).join('');
}

export function renderMiraclesTab(containerEl, {
  onNavigateVerse = null,
  docked = false,
  registerTopControls = null,
  syncTopControls = null
} = {}) {
  if (!containerEl) return () => {};

  let scopeType = 'all';
  let selectedGroupId = 'gospels';
  let selectedBook = 40;
  let activePerformer = 'Todos';
  let activeDomain = 'all';
  let searchQuery = '';
  let activePreviewKey = '';
  let destroyed = false;

  const booksWithMiracles = Array.from(
    new Set(MIRACLES_DATA.flatMap((m) => m.refs.map((r) => r.book)))
  ).sort((a, b) => a - b);

  function notifyTopControls(rebuildDropdown = true) {
    if (docked && typeof syncTopControls === 'function') {
      syncTopControls({ rebuildDropdown });
    }
  }

  function hasActiveFilters() {
    return Boolean(
      scopeType !== 'all' ||
      activePerformer !== 'Todos' ||
      activeDomain !== 'all' ||
      searchQuery.trim()
    );
  }

  function resetFilters() {
    scopeType = 'all';
    activePerformer = 'Todos';
    activeDomain = 'all';
    searchQuery = '';
    activePreviewKey = '';
  }

  function matchesScope(m) {
    if (scopeType === 'all') return true;
    if (scopeType === 'ot') return m.refs.some((r) => r.book <= 39);
    if (scopeType === 'nt') return m.refs.some((r) => r.book >= 40);
    if (scopeType === 'group') {
      const grpSet = new Set(getBookGroupById(selectedGroupId).books);
      return m.refs.some((r) => grpSet.has(r.book));
    }
    if (scopeType === 'book') {
      return m.refs.some((r) => r.book === selectedBook);
    }
    return true;
  }

  function buildControlsHtml() {
    return `
      <section class="vs-card">
        <div class="vs-card-title">Milagres da Bíblia — AT &amp; NT (${MIRACLES_DATA.length} registros)</div>
        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn${scopeType === 'all' ? ' is-active' : ''}" data-mir-scope="all">Toda a Bíblia</button>
          <button type="button" class="vs-chip-btn${scopeType === 'ot' ? ' is-active' : ''}" data-mir-scope="ot">AT</button>
          <button type="button" class="vs-chip-btn${scopeType === 'nt' ? ' is-active' : ''}" data-mir-scope="nt">NT</button>
          <button type="button" class="vs-chip-btn${scopeType === 'group' ? ' is-active' : ''}" data-mir-scope="group">Coleção</button>
          <button type="button" class="vs-chip-btn${scopeType === 'book' ? ' is-active' : ''}" data-mir-scope="book">Livro</button>
        </div>

        <div class="vs-controls-grid">
          ${scopeType === 'group' ? `<select class="vs-select" id="vs-mir-group">${buildGroupOptgroupsHtml(selectedGroupId)}</select>` : ''}
          ${scopeType === 'book' ? `<select class="vs-select" id="vs-mir-book">${booksWithMiracles.map((b) => `<option value="${b}" ${b === selectedBook ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`).join('')}</select>` : ''}
          <select class="vs-select" id="vs-mir-perf" aria-label="Quem realizou o milagre">
            ${PERFORMERS.map((p) => `<option value="${escapeHtml(p)}" ${p === activePerformer ? 'selected' : ''}>Realizador: ${escapeHtml(p)}</option>`).join('')}
          </select>
          <input type="search" class="vs-select" id="vs-mir-search" value="${escapeHtml(searchQuery)}" placeholder="Buscar milagre ou local..." autocomplete="off" />
          ${hasActiveFilters() ? '<button type="button" class="vs-chip-btn" id="vs-mir-clear-flt">Limpar</button>' : ''}
        </div>

        <div class="vs-seg-row">
          ${MIRACLE_DOMAINS.map((d) => `
            <button type="button" class="vs-chip-btn${activeDomain === d.id ? ' is-active' : ''}" data-mir-dom="${d.id}">
              ${escapeHtml(d.label)}
            </button>
          `).join('')}
        </div>
      </section>
    `;
  }

  function bindControls(scopeRoot, { isDropdown = false } = {}) {
    if (!scopeRoot) return;
    scopeRoot.querySelectorAll('[data-mir-scope]').forEach((btn) => {
      btn.addEventListener('click', () => {
        scopeType = btn.getAttribute('data-mir-scope') || 'all';
        activePreviewKey = '';
        notifyTopControls(true);
        render();
      });
    });

    scopeRoot.querySelector('#vs-mir-group')?.addEventListener('change', (ev) => {
      selectedGroupId = ev.target.value || 'gospels';
      activePreviewKey = '';
      notifyTopControls(false);
      render();
    });

    scopeRoot.querySelector('#vs-mir-book')?.addEventListener('change', (ev) => {
      selectedBook = Number(ev.target.value) || 40;
      activePreviewKey = '';
      notifyTopControls(false);
      render();
    });

    scopeRoot.querySelector('#vs-mir-perf')?.addEventListener('change', (ev) => {
      activePerformer = ev.target.value || 'Todos';
      activePreviewKey = '';
      notifyTopControls(true);
      render();
    });

    scopeRoot.querySelector('#vs-mir-clear-flt')?.addEventListener('click', () => {
      resetFilters();
      notifyTopControls(true);
      render();
    });

    scopeRoot.querySelector('#vs-mir-search')?.addEventListener('input', (ev) => {
      searchQuery = ev.target.value || '';
      activePreviewKey = '';
      if (isDropdown) {
        notifyTopControls(false);
        render();
      } else {
        render();
        const inp = containerEl.querySelector('#vs-mir-search');
        if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
      }
    });

    scopeRoot.querySelectorAll('[data-mir-dom]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeDomain = btn.getAttribute('data-mir-dom') || 'all';
        activePreviewKey = '';
        notifyTopControls(true);
        render();
      });
    });
  }

  if (docked && typeof registerTopControls === 'function') {
    registerTopControls({
      getLabel: () => {
        const parts = [];
        if (scopeType === 'ot') parts.push('AT');
        else if (scopeType === 'nt') parts.push('NT');
        else if (scopeType === 'group') parts.push(getBookGroupById(selectedGroupId).label);
        else if (scopeType === 'book') parts.push(getBookName(selectedBook));

        if (activePerformer !== 'Todos') parts.push(activePerformer);
        if (activeDomain !== 'all') {
          const dObj = MIRACLE_DOMAINS.find((d) => d.id === activeDomain);
          if (dObj) parts.push(dObj.label);
        }
        if (searchQuery.trim()) parts.push(`"${searchQuery.trim()}"`);
        return parts.length ? parts.join(' • ') : `Todos (${MIRACLES_DATA.length})`;
      },
      hasDot: hasActiveFilters,
      buildHtml: buildControlsHtml,
      bind: (slotEl) => bindControls(slotEl, { isDropdown: true })
    });
  }

  function openInlineMiracleRef({ title, subtitle, refLbl, key }) {
    const host = containerEl.querySelector('#vs-mir-inline-host');
    if (!host) return;
    if (!refLbl) {
      activePreviewKey = '';
      host.innerHTML = '';
      return;
    }

    activePreviewKey = key;
    containerEl.querySelectorAll('[data-mir-ref-key]').forEach((b) => {
      b.classList.toggle('is-active', b.getAttribute('data-mir-ref-key') === activePreviewKey);
    });

    renderInlinePassageBox(host, {
      title,
      subtitle,
      refs: refLbl,
      onNavigateVerse,
      onClose: () => {
        activePreviewKey = '';
        containerEl.querySelectorAll('[data-mir-ref-key]').forEach((b) => b.classList.remove('is-active'));
      }
    });

    window.requestAnimationFrame(() => {
      host.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }

  function render() {
    if (destroyed || !containerEl) return;

    const qNorm = normalizeWordKey(searchQuery);
    const filtered = MIRACLES_DATA.filter((m) => {
      if (!matchesScope(m)) return false;
      if (activePerformer !== 'Todos' && m.performer !== activePerformer) return false;
      if (activeDomain !== 'all' && m.domain !== activeDomain) return false;
      if (qNorm) {
        const hay = normalizeWordKey(`${m.title} ${m.place} ${m.performer}`);
        if (!hay.includes(qNorm)) return false;
      }
      return true;
    });

    const domainMap = new Map(MIRACLE_DOMAINS.map((d) => [d.id, d]));
    const counts = {
      healing: filtered.filter((m) => m.domain === 'healing').length,
      nature: filtered.filter((m) => m.domain === 'nature').length,
      deliverance: filtered.filter((m) => m.domain === 'deliverance').length,
      resurrection: filtered.filter((m) => m.domain === 'resurrection').length
    };

    containerEl.innerHTML = `
      <div class="vs-kpi-grid">
        <div class="vs-kpi-card"><span class="vs-kpi-label">Curas Físicas</span><span class="vs-kpi-value" style="color:#0d9488;">${counts.healing}</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">Natureza &amp; Provisão</span><span class="vs-kpi-value" style="color:#2563eb;">${counts.nature}</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">Libertação &amp; Juízo</span><span class="vs-kpi-value" style="color:#7c3aed;">${counts.deliverance}</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">Ressurreições</span><span class="vs-kpi-value" style="color:#e11d48;">${counts.resurrection}</span></div>
      </div>

      ${docked ? '' : buildControlsHtml()}

      <div id="vs-mir-inline-host"></div>

      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Exibindo ${filtered.length} milagre(s)</span>
          ${docked && hasActiveFilters()
            ? '<button type="button" class="vs-chip-btn" id="vs-mir-clear-inline">Limpar filtro</button>'
            : '<span style="color:var(--text-muted);">toque na referência para ler a passagem aqui</span>'}
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(265px,1fr));gap:9px;">
          ${filtered.map((m, mIdx) => {
            const dom = domainMap.get(m.domain) || MIRACLE_DOMAINS[0];
            return `
              <article style="padding:12px;border-radius:10px;border:1px solid var(--border);border-left:4px solid ${dom.color};background:var(--bg-app);display:flex;flex-direction:column;gap:6px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
                  <span style="font-size:12px;font-weight:700;text-transform:uppercase;color:${dom.color};">${escapeHtml(dom.label)}</span>
                  <span style="font-size:12px;font-weight:600;color:var(--text-muted);">${escapeHtml(m.performer)}</span>
                </div>
                <strong>${escapeHtml(m.title)}</strong>
                <div style="font-size:12.5px;color:var(--text-muted);">${escapeHtml(m.place)}</div>
                <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:auto;padding-top:4px;">
                  ${m.refs.map((r, rIdx) => {
                    const rKey = `${mIdx}:${rIdx}:${r.lbl}`;
                    return `
                      <button
                        type="button"
                        class="app-open-ref-btn${activePreviewKey === rKey ? ' is-active' : ''}"
                        data-mir-ref-key="${escapeHtml(rKey)}"
                        data-mir-idx="${mIdx}"
                        data-mir-ref-lbl="${escapeHtml(r.lbl)}"
                      >${escapeHtml(r.lbl)}</button>
                    `;
                  }).join('')}
                </div>
              </article>
            `;
          }).join('') || '<div style="padding:18px;text-align:center;color:var(--text-muted);">Nenhum milagre encontrado para este filtro.</div>'}
        </div>
      </section>
    `;

    if (!docked) {
      bindControls(containerEl, { isDropdown: false });
    } else {
      containerEl.querySelector('#vs-mir-clear-inline')?.addEventListener('click', () => {
        resetFilters();
        notifyTopControls(true);
        render();
      });
    }

    containerEl.querySelectorAll('[data-mir-ref-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-mir-ref-key') || '';
        const mIdx = Number(btn.getAttribute('data-mir-idx'));
        const refLbl = btn.getAttribute('data-mir-ref-lbl') || '';
        const miracle = filtered[mIdx];
        if (!miracle || !refLbl) return;

        if (activePreviewKey === key) {
          openInlineMiracleRef({ refLbl: '' });
          btn.classList.remove('is-active');
          return;
        }

        openInlineMiracleRef({
          title: miracle.title,
          subtitle: `${miracle.performer} • ${miracle.place}`,
          refLbl,
          key
        });
      });
    });
  }

  render();
  return () => { destroyed = true; };
}

// FIM visual-studio-miracles.js

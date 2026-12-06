import { normalizeWordKey } from '../formats/analytics-service.js';
import { escapeHtml } from './visual-studio-renderers.js';

const HARMONY_PERIODS = [
  { id: 'all', label: 'Todos os períodos' },
  { id: 'birth', label: 'Nascimento e Infância' },
  { id: 'prep', label: 'Preparação e Início' },
  { id: 'galilee', label: 'Ministério na Galileia' },
  { id: 'north', label: 'Retiros e Ensino aos Doze' },
  { id: 'judea', label: 'Caminho para Jerusalém (Judeia/Pereia)' },
  { id: 'passion', label: 'Semana da Paixão' },
  { id: 'resurrection', label: 'Ressurreição e Ascensão' }
];

const GOSPEL_META = [
  { key: 'mt', book: 40, name: 'Mateus', abbr: 'Mt', color: '#2563eb' },
  { key: 'mc', book: 41, name: 'Marcos', abbr: 'Mc', color: '#0d9488' },
  { key: 'lc', book: 42, name: 'Lucas', abbr: 'Lc', color: '#d97706' },
  { key: 'jo', book: 43, name: 'João', abbr: 'Jo', color: '#e11d48' }
];

// core: true indica que o evento também aparece na Lista Essencial (resumida)
const HARMONY_EVENTS = [
  // NASCIMENTO E INFÂNCIA
  { core: true, period: 'birth', title: 'Prólogo: O Verbo eterno se fez carne', mt: null, mc: null, lc: null, jo: { ch: 1, v: 1, label: '1:1–18' } },
  { core: false, period: 'birth', title: 'Prólogo de Lucas a Teófilo', mt: null, mc: null, lc: { ch: 1, v: 1, label: '1:1–4' }, jo: null },
  { core: false, period: 'birth', title: 'Anúncio do nascimento de João Batista a Zacarias', mt: null, mc: null, lc: { ch: 1, v: 5, label: '1:5–25' }, jo: null },
  { core: false, period: 'birth', title: 'Anunciação a Maria e visita a Isabel (Magnificat)', mt: null, mc: null, lc: { ch: 1, v: 26, label: '1:26–56' }, jo: null },
  { core: false, period: 'birth', title: 'Nascimento de João Batista (Benedictus)', mt: null, mc: null, lc: { ch: 1, v: 57, label: '1:57–80' }, jo: null },
  { core: true, period: 'birth', title: 'Genealogia de Jesus', mt: { ch: 1, v: 1, label: '1:1–17' }, mc: null, lc: { ch: 3, v: 23, label: '3:23–38' }, jo: null },
  { core: true, period: 'birth', title: 'Nascimento de Jesus em Belém e pastores', mt: { ch: 1, v: 18, label: '1:18–25' }, mc: null, lc: { ch: 2, v: 1, label: '2:1–20' }, jo: null },
  { core: false, period: 'birth', title: 'Apresentação no Templo (Simeão e Ana)', mt: null, mc: null, lc: { ch: 2, v: 21, label: '2:21–38' }, jo: null },
  { core: true, period: 'birth', title: 'Visita dos magos, fuga para o Egito e retorno a Nazaré', mt: { ch: 2, v: 1, label: '2:1–23' }, mc: null, lc: null, jo: null },
  { core: true, period: 'birth', title: 'Jesus aos 12 anos no Templo', mt: null, mc: null, lc: { ch: 2, v: 41, label: '2:41–52' }, jo: null },

  // PREPARAÇÃO E INÍCIO
  { core: true, period: 'prep', title: 'Ministério de João Batista no deserto', mt: { ch: 3, v: 1, label: '3:1–12' }, mc: { ch: 1, v: 1, label: '1:1–8' }, lc: { ch: 3, v: 1, label: '3:1–18' }, jo: { ch: 1, v: 19, label: '1:19–28' } },
  { core: true, period: 'prep', title: 'Batismo de Jesus no rio Jordão', mt: { ch: 3, v: 13, label: '3:13–17' }, mc: { ch: 1, v: 9, label: '1:9–11' }, lc: { ch: 3, v: 21, label: '3:21–22' }, jo: { ch: 1, v: 29, label: '1:29–34' } },
  { core: true, period: 'prep', title: 'Tentação de Jesus no deserto', mt: { ch: 4, v: 1, label: '4:1–11' }, mc: { ch: 1, v: 12, label: '1:12–13' }, lc: { ch: 4, v: 1, label: '4:1–13' }, jo: null },
  { core: true, period: 'prep', title: 'Bodas de Caná (água em vinho)', mt: null, mc: null, lc: null, jo: { ch: 2, v: 1, label: '2:1–11' } },
  { core: false, period: 'prep', title: 'Primeira purificação do Templo', mt: null, mc: null, lc: null, jo: { ch: 2, v: 13, label: '2:13–25' } },
  { core: true, period: 'prep', title: 'Conversa com Nicodemos (Novo Nascimento)', mt: null, mc: null, lc: null, jo: { ch: 3, v: 1, label: '3:1–21' } },
  { core: false, period: 'prep', title: 'A mulher samaritana no poço de Sicar', mt: null, mc: null, lc: null, jo: { ch: 4, v: 1, label: '4:1–42' } },
  { core: false, period: 'prep', title: 'Cura do filho do oficial do rei', mt: null, mc: null, lc: null, jo: { ch: 4, v: 46, label: '4:46–54' } },

  // MINISTÉRIO NA GALILEIA
  { core: false, period: 'galilee', title: 'Rejeição inicial na sinagoga de Nazaré', mt: null, mc: null, lc: { ch: 4, v: 16, label: '4:16–30' }, jo: null },
  { core: true, period: 'galilee', title: 'Chamado dos primeiros discípulos pescadores', mt: { ch: 4, v: 18, label: '4:18–22' }, mc: { ch: 1, v: 16, label: '1:16–20' }, lc: { ch: 5, v: 1, label: '5:1–11' }, jo: { ch: 1, v: 35, label: '1:35–51' } },
  { core: false, period: 'galilee', title: 'Dia de curas em Cafarnaum (sogra de Pedro)', mt: { ch: 8, v: 14, label: '8:14–17' }, mc: { ch: 1, v: 21, label: '1:21–34' }, lc: { ch: 4, v: 31, label: '4:31–41' }, jo: null },
  { core: false, period: 'galilee', title: 'Purificação de um leproso', mt: { ch: 8, v: 1, label: '8:1–4' }, mc: { ch: 1, v: 40, label: '1:40–45' }, lc: { ch: 5, v: 12, label: '5:12–16' }, jo: null },
  { core: false, period: 'galilee', title: 'Paralítico descido pelo telhado', mt: { ch: 9, v: 1, label: '9:1–8' }, mc: { ch: 2, v: 1, label: '2:1–12' }, lc: { ch: 5, v: 17, label: '5:17–26' }, jo: null },
  { core: false, period: 'galilee', title: 'Chamado de Mateus (Levi) e questão do jejum', mt: { ch: 9, v: 9, label: '9:9–17' }, mc: { ch: 2, v: 13, label: '2:13–22' }, lc: { ch: 5, v: 27, label: '5:27–39' }, jo: null },
  { core: false, period: 'galilee', title: 'Paralítico no tanque de Betesda', mt: null, mc: null, lc: null, jo: { ch: 5, v: 1, label: '5:1–47' } },
  { core: false, period: 'galilee', title: 'Controvérsias sobre o Sábado (espigas e mão seca)', mt: { ch: 12, v: 1, label: '12:1–14' }, mc: { ch: 2, v: 23, label: '2:23–3:6' }, lc: { ch: 6, v: 1, label: '6:1–11' }, jo: null },
  { core: false, period: 'galilee', title: 'Escolha dos Doze Apóstolos', mt: { ch: 10, v: 1, label: '10:1–4' }, mc: { ch: 3, v: 13, label: '3:13–19' }, lc: { ch: 6, v: 12, label: '6:12–16' }, jo: null },
  { core: true, period: 'galilee', title: 'Sermão do Monte / Sermão da Planície', mt: { ch: 5, v: 1, label: '5:1–7:29' }, mc: null, lc: { ch: 6, v: 20, label: '6:20–49' }, jo: null },
  { core: false, period: 'galilee', title: 'Cura do servo do centurião romano', mt: { ch: 8, v: 5, label: '8:5–13' }, mc: null, lc: { ch: 7, v: 1, label: '7:1–10' }, jo: null },
  { core: false, period: 'galilee', title: 'Ressurreição do filho da viúva de Naim', mt: null, mc: null, lc: { ch: 7, v: 11, label: '7:11–17' }, jo: null },
  { core: false, period: 'galilee', title: 'Mensageiros de João Batista preso', mt: { ch: 11, v: 2, label: '11:2–19' }, mc: null, lc: { ch: 7, v: 18, label: '7:18–35' }, jo: null },
  { core: false, period: 'galilee', title: 'Mulher pecadora unge os pés de Jesus', mt: null, mc: null, lc: { ch: 7, v: 36, label: '7:36–50' }, jo: null },
  { core: false, period: 'galilee', title: 'Acusação de Belzebu e pecado imperdoável', mt: { ch: 12, v: 22, label: '12:22–37' }, mc: { ch: 3, v: 20, label: '3:20–30' }, lc: { ch: 11, v: 14, label: '11:14–23' }, jo: null },
  { core: true, period: 'galilee', title: 'Parábola do Semeador e Parábolas do Reino', mt: { ch: 13, v: 1, label: '13:1–52' }, mc: { ch: 4, v: 1, label: '4:1–34' }, lc: { ch: 8, v: 4, label: '8:4–18' }, jo: null },
  { core: true, period: 'galilee', title: 'Jesus acalma a tempestade no mar', mt: { ch: 8, v: 23, label: '8:23–27' }, mc: { ch: 4, v: 35, label: '4:35–41' }, lc: { ch: 8, v: 22, label: '8:22–25' }, jo: null },
  { core: false, period: 'galilee', title: 'Endemoninhado gadareno (Legião)', mt: { ch: 8, v: 28, label: '8:28–34' }, mc: { ch: 5, v: 1, label: '5:1–20' }, lc: { ch: 8, v: 26, label: '8:26–39' }, jo: null },
  { core: false, period: 'galilee', title: 'Filha de Jairo e mulher com fluxo de sangue', mt: { ch: 9, v: 18, label: '9:18–26' }, mc: { ch: 5, v: 21, label: '5:21–43' }, lc: { ch: 8, v: 40, label: '8:40–56' }, jo: null },
  { core: false, period: 'galilee', title: 'Envio missionário dos Doze', mt: { ch: 10, v: 5, label: '10:5–42' }, mc: { ch: 6, v: 7, label: '6:7–13' }, lc: { ch: 9, v: 1, label: '9:1–6' }, jo: null },
  { core: false, period: 'galilee', title: 'Morte de João Batista por Herodes Antipas', mt: { ch: 14, v: 1, label: '14:1–12' }, mc: { ch: 6, v: 14, label: '6:14–29' }, lc: { ch: 9, v: 7, label: '9:7–9' }, jo: null },
  { core: true, period: 'galilee', title: 'Multiplicação dos 5 pães e 2 peixes (5 mil)', mt: { ch: 14, v: 13, label: '14:13–21' }, mc: { ch: 6, v: 30, label: '6:30–44' }, lc: { ch: 9, v: 10, label: '9:10–17' }, jo: { ch: 6, v: 1, label: '6:1–15' } },
  { core: true, period: 'galilee', title: 'Jesus anda sobre as águas', mt: { ch: 14, v: 22, label: '14:22–33' }, mc: { ch: 6, v: 45, label: '6:45–52' }, lc: null, jo: { ch: 6, v: 16, label: '6:16–21' } },
  { core: false, period: 'galilee', title: 'Discurso do Pão da Vida em Cafarnaum', mt: null, mc: null, lc: null, jo: { ch: 6, v: 22, label: '6:22–71' } },

  // RETIROS E ENSINO AOS DOZE
  { core: false, period: 'north', title: 'Tradição dos anciãos e pureza interior', mt: { ch: 15, v: 1, label: '15:1–20' }, mc: { ch: 7, v: 1, label: '7:1–23' }, lc: null, jo: null },
  { core: false, period: 'north', title: 'Fé da mulher siro-fenícia (cananeia)', mt: { ch: 15, v: 21, label: '15:21–28' }, mc: { ch: 7, v: 24, label: '7:24–30' }, lc: null, jo: null },
  { core: false, period: 'north', title: 'Multiplicação para 4 mil em Decápolis', mt: { ch: 15, v: 32, label: '15:32–39' }, mc: { ch: 8, v: 1, label: '8:1–10' }, lc: null, jo: null },
  { core: true, period: 'north', title: 'Confissão de Pedro em Cesareia de Filipe', mt: { ch: 16, v: 13, label: '16:13–20' }, mc: { ch: 8, v: 27, label: '8:27–30' }, lc: { ch: 9, v: 18, label: '9:18–21' }, jo: { ch: 6, v: 68, label: '6:68–69' } },
  { core: false, period: 'north', title: 'Primeiro anúncio da morte e ressurreição', mt: { ch: 16, v: 21, label: '16:21–28' }, mc: { ch: 8, v: 31, label: '8:31–9:1' }, lc: { ch: 9, v: 22, label: '9:22–27' }, jo: null },
  { core: true, period: 'north', title: 'Transfiguração no monte', mt: { ch: 17, v: 1, label: '17:1–13' }, mc: { ch: 9, v: 2, label: '9:2–13' }, lc: { ch: 9, v: 28, label: '9:28–36' }, jo: null },
  { core: false, period: 'north', title: 'Cura do menino lunático/endemoninhado', mt: { ch: 17, v: 14, label: '17:14–21' }, mc: { ch: 9, v: 14, label: '9:14–29' }, lc: { ch: 9, v: 37, label: '9:37–43' }, jo: null },
  { core: false, period: 'north', title: 'Quem é o maior no Reino e perdão fraterno', mt: { ch: 18, v: 1, label: '18:1–35' }, mc: { ch: 9, v: 33, label: '9:33–50' }, lc: { ch: 9, v: 46, label: '9:46–50' }, jo: null },

  // CAMINHO PARA JERUSALÉM (JUDEIA / PEREIA)
  { core: false, period: 'judea', title: 'Jesus na Festa dos Tabernáculos (Água Viva e Luz)', mt: null, mc: null, lc: null, jo: { ch: 7, v: 1, label: '7:1–8:59' } },
  { core: false, period: 'judea', title: 'Cura do cego de nascença (Siloé) e Bom Pastor', mt: null, mc: null, lc: null, jo: { ch: 9, v: 1, label: '9:1–10:21' } },
  { core: false, period: 'judea', title: 'Envio dos Setenta e Dois discípulos', mt: null, mc: null, lc: { ch: 10, v: 1, label: '10:1–24' }, jo: null },
  { core: true, period: 'judea', title: 'Parábola do Bom Samaritano', mt: null, mc: null, lc: { ch: 10, v: 25, label: '10:25–37' }, jo: null },
  { core: false, period: 'judea', title: 'Marta e Maria em Betânia', mt: null, mc: null, lc: { ch: 10, v: 38, label: '10:38–42' }, jo: null },
  { core: true, period: 'judea', title: 'Parábolas da Ovelha, Dracma e Filho Pródigo', mt: { ch: 18, v: 12, label: '18:12–14' }, mc: null, lc: { ch: 15, v: 1, label: '15:1–32' }, jo: null },
  { core: true, period: 'judea', title: 'Ressurreição de Lázaro em Betânia', mt: null, mc: null, lc: null, jo: { ch: 11, v: 1, label: '11:1–44' } },
  { core: false, period: 'judea', title: 'Cura dos dez leprosos', mt: null, mc: null, lc: { ch: 17, v: 11, label: '17:11–19' }, jo: null },
  { core: false, period: 'judea', title: 'Jesus abençoa as crianças', mt: { ch: 19, v: 13, label: '19:13–15' }, mc: { ch: 10, v: 13, label: '10:13–16' }, lc: { ch: 18, v: 15, label: '18:15–17' }, jo: null },
  { core: true, period: 'judea', title: 'O jovem rico', mt: { ch: 19, v: 16, label: '19:16–30' }, mc: { ch: 10, v: 17, label: '10:17–31' }, lc: { ch: 18, v: 18, label: '18:18–30' }, jo: null },
  { core: false, period: 'judea', title: 'Cura do cego Bartimeu em Jericó', mt: { ch: 20, v: 29, label: '20:29–34' }, mc: { ch: 10, v: 46, label: '10:46–52' }, lc: { ch: 18, v: 35, label: '18:35–43' }, jo: null },
  { core: true, period: 'judea', title: 'Encontro com Zaqueu em Jericó', mt: null, mc: null, lc: { ch: 19, v: 1, label: '19:1–10' }, jo: null },

  // SEMANA DA PAIXÃO
  { core: false, period: 'passion', title: 'Unção de Jesus em Betânia por Maria', mt: { ch: 26, v: 6, label: '26:6–13' }, mc: { ch: 14, v: 3, label: '14:3–9' }, lc: null, jo: { ch: 12, v: 1, label: '12:1–8' } },
  { core: true, period: 'passion', title: 'Entrada triunfal em Jerusalém', mt: { ch: 21, v: 1, label: '21:1–11' }, mc: { ch: 11, v: 1, label: '11:1–11' }, lc: { ch: 19, v: 28, label: '19:28–40' }, jo: { ch: 12, v: 12, label: '12:12–19' } },
  { core: true, period: 'passion', title: 'Purificação do Templo', mt: { ch: 21, v: 12, label: '21:12–17' }, mc: { ch: 11, v: 15, label: '11:15–19' }, lc: { ch: 19, v: 45, label: '19:45–48' }, jo: { ch: 2, v: 13, label: '2:13–22' } },
  { core: false, period: 'passion', title: 'Debates no Templo (Tributo a César e Maior Mandamento)', mt: { ch: 22, v: 15, label: '22:15–46' }, mc: { ch: 12, v: 13, label: '12:13–37' }, lc: { ch: 20, v: 20, label: '20:20–44' }, jo: null },
  { core: false, period: 'passion', title: 'Sermão Profético (Monte das Oliveiras)', mt: { ch: 24, v: 1, label: '24:1–25:46' }, mc: { ch: 13, v: 1, label: '13:1–37' }, lc: { ch: 21, v: 5, label: '21:5–36' }, jo: null },
  { core: true, period: 'passion', title: 'Última Ceia / Lava-pés e Discurso do Cenáculo', mt: { ch: 26, v: 17, label: '26:17–30' }, mc: { ch: 14, v: 12, label: '14:12–26' }, lc: { ch: 22, v: 7, label: '22:7–23' }, jo: { ch: 13, v: 1, label: '13:1–17:26' } },
  { core: true, period: 'passion', title: 'Agonia no Getsêmani e prisão de Jesus', mt: { ch: 26, v: 36, label: '26:36–56' }, mc: { ch: 14, v: 32, label: '14:32–52' }, lc: { ch: 22, v: 39, label: '22:39–53' }, jo: { ch: 18, v: 1, label: '18:1–12' } },
  { core: false, period: 'passion', title: 'Julgamento no Sinédrio e negação de Pedro', mt: { ch: 26, v: 57, label: '26:57–75' }, mc: { ch: 14, v: 53, label: '14:53–72' }, lc: { ch: 22, v: 54, label: '22:54–71' }, jo: { ch: 18, v: 13, label: '18:13–27' } },
  { core: true, period: 'passion', title: 'Julgamento diante de Pilatos (e Herodes em Lc)', mt: { ch: 27, v: 11, label: '27:11–26' }, mc: { ch: 15, v: 1, label: '15:1–15' }, lc: { ch: 23, v: 1, label: '23:1–25' }, jo: { ch: 18, v: 28, label: '18:28–19:16' } },
  { core: true, period: 'passion', title: 'Crucificação e morte no Gólgota', mt: { ch: 27, v: 32, label: '27:32–56' }, mc: { ch: 15, v: 21, label: '15:21–41' }, lc: { ch: 23, v: 26, label: '23:26–49' }, jo: { ch: 19, v: 17, label: '19:17–37' } },
  { core: true, period: 'passion', title: 'Sepultamento no túmulo de José de Arimateia', mt: { ch: 27, v: 57, label: '27:57–61' }, mc: { ch: 15, v: 42, label: '15:42–47' }, lc: { ch: 23, v: 50, label: '23:50–56' }, jo: { ch: 19, v: 38, label: '19:38–42' } },

  // RESSURREIÇÃO E ASCENSÃO
  { core: true, period: 'resurrection', title: 'Túmulo vazio e anúncio da ressurreição', mt: { ch: 28, v: 1, label: '28:1–10' }, mc: { ch: 16, v: 1, label: '16:1–8' }, lc: { ch: 24, v: 1, label: '24:1–12' }, jo: { ch: 20, v: 1, label: '20:1–18' } },
  { core: true, period: 'resurrection', title: 'Caminho de Emaús', mt: null, mc: { ch: 16, v: 12, label: '16:12–13' }, lc: { ch: 24, v: 13, label: '24:13–35' }, jo: null },
  { core: false, period: 'resurrection', title: 'Aparições aos discípulos em Jerusalém (e Tomé)', mt: null, mc: { ch: 16, v: 14, label: '16:14' }, lc: { ch: 24, v: 36, label: '24:36–43' }, jo: { ch: 20, v: 19, label: '20:19–29' } },
  { core: true, period: 'resurrection', title: 'Grande Comissão / Restauração de Pedro na Galileia', mt: { ch: 28, v: 16, label: '28:16–20' }, mc: { ch: 16, v: 15, label: '16:15–18' }, lc: { ch: 24, v: 44, label: '24:44–49' }, jo: { ch: 21, v: 1, label: '21:1–25' } },
  { core: false, period: 'resurrection', title: 'Ascensão de Jesus aos céus', mt: null, mc: { ch: 16, v: 19, label: '16:19–20' }, lc: { ch: 24, v: 50, label: '24:50–53' }, jo: null }
];

function getCoverageType(ev) {
  const cnt = [ev.mt, ev.mc, ev.lc, ev.jo].filter(Boolean).length;
  if (cnt === 4) return { id: 'all4', label: '4 Evangelhos', color: '#059669' };
  if (cnt === 1) return { id: 'unique', label: 'Exclusivo', color: '#e11d48' };
  if (ev.mt && ev.mc && ev.lc && !ev.jo) return { id: 'synoptic', label: 'Sinóticos', color: '#2563eb' };
  return { id: 'partial', label: `${cnt} Evangelhos`, color: '#d97706' };
}

function ensureHarmonyStyles() {
  if (typeof document === 'undefined' || document.getElementById('vs-harmony-styles')) return;
  const style = document.createElement('style');
  style.id = 'vs-harmony-styles';
  style.textContent = `
    .vs-harm-table-wrap {
      width: 100%;
      overflow-x: auto;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.1));
    }
    .vs-harm-table {
      width: 100%;
      min-width: 580px;
      border-collapse: collapse;
      font-size: 12.2px;
    }
    .vs-harm-table th {
      padding: 8px 8px;
      background: var(--bg-app, #f7f5f0);
      color: var(--text-muted, #626d7a);
      font-size: 11px;
      text-transform: uppercase;
      border-bottom: 1px solid var(--border, rgba(0, 0, 0, 0.1));
      text-align: left;
    }
    .vs-harm-table td {
      padding: 7px 8px;
      border-bottom: 1px solid var(--border, rgba(0, 0, 0, 0.07));
      vertical-align: middle;
    }
    .vs-harm-ref {
      display: inline-block;
      padding: 3px 7px;
      border-radius: 6px;
      border: 1px solid rgba(37, 97, 160, 0.3);
      background: var(--bg-app, #f7f5f0);
      color: var(--accent, #2561a0);
      font-size: 11.5px;
      font-weight: 800;
      cursor: pointer;
      white-space: nowrap;
    }
    .vs-harm-empty { color: var(--text-muted, #94a3b8); opacity: 0.45; font-size: 12px; }
    .vs-harm-tag {
      display: inline-block;
      padding: 1px 6px;
      border-radius: 999px;
      font-size: 10px;
      font-weight: 700;
      color: #ffffff;
      margin-top: 3px;
    }
    .vs-harm-flow-stage {
      width: 100%;
      overflow-x: auto;
      border-radius: 12px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.1));
      background: var(--bg-app, #f7f5f0);
      padding: 8px;
      -webkit-overflow-scrolling: touch;
    }
    [data-theme="dark"] .vs-harm-flow-stage {
      background: #10151c;
    }
  `;
  document.head.appendChild(style);
}

/**
 * Gráfico estilo Viz.Bible Gospel Parallels Visualizer:
 * 4 trilhas coloridas que convergem nos pontos compartilhados e se ramificam nos trechos próprios.
 */
function buildParallelsFlowSvgHtml(events, selectedIdx) {
  if (!events.length) {
    return '<div style="padding:18px;text-align:center;font-size:12.5px;color:var(--text-muted);">Nenhum evento neste filtro.</div>';
  }

  const ROW_H = 26;
  const TOP_PAD = 34;
  const H = TOP_PAD + events.length * ROW_H + 18;
  const W = 680;
  const LANE_X = { mt: 62, mc: 112, lc: 162, jo: 212 };
  const CONVERGE_X = 137;
  const LABEL_X = 248;

  const trackPaths = { mt: [], mc: [], lc: [], jo: [] };
  const nodesHtml = [];

  events.forEach((ev, idx) => {
    const y = TOP_PAD + idx * ROW_H;
    const presentKeys = GOSPEL_META.filter((g) => Boolean(ev[g.key])).map((g) => g.key);
    const isShared = presentKeys.length >= 2;
    const isSel = idx === selectedIdx;

    for (const g of GOSPEL_META) {
      if (!ev[g.key]) continue;
      const x = isShared ? CONVERGE_X : LANE_X[g.key];
      trackPaths[g.key].push({ x, y });
    }

    const startGuideX = isShared ? CONVERGE_X : LANE_X[presentKeys[0]];
    nodesHtml.push(`
      <g data-harm-sel="${idx}" style="cursor:pointer;">
        ${isSel ? `<rect x="12" y="${y - 11}" width="${W - 24}" height="22" rx="6" fill="var(--accent,#2561a0)" fill-opacity="0.12"></rect>` : ''}
        <line x1="${startGuideX}" y1="${y}" x2="${LABEL_X - 8}" y2="${y}" stroke="currentColor" stroke-opacity="${isSel ? '0.35' : '0.12'}" stroke-dasharray="2 2"></line>
        ${isShared
          ? `<circle cx="${CONVERGE_X}" cy="${y}" r="${isSel ? 7 : 5.2}" fill="${getCoverageType(ev).color}" stroke="var(--bg-surface,#fff)" stroke-width="2"></circle>`
          : `<circle cx="${LANE_X[presentKeys[0]]}" cy="${y}" r="${isSel ? 6.5 : 4.5}" fill="${GOSPEL_META.find((g) => g.key === presentKeys[0]).color}" stroke="var(--bg-surface,#fff)" stroke-width="1.8"></circle>`}
        <text x="${LABEL_X}" y="${y + 4}" font-size="11.2" font-weight="${isSel ? '900' : '600'}" fill="${isSel ? 'var(--accent,#2561a0)' : 'currentColor'}">
          ${escapeHtml(ev.title.length > 52 ? `${ev.title.slice(0, 50)}…` : ev.title)}
        </text>
      </g>
    `);
  });

  const curvesHtml = GOSPEL_META.map((g) => {
    const pts = trackPaths[g.key];
    if (pts.length < 2) return '';
    let d = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 1; i < pts.length; i++) {
      const p0 = pts[i - 1];
      const p1 = pts[i];
      const midY = (p0.y + p1.y) / 2;
      d += ` C ${p0.x} ${midY.toFixed(1)}, ${p1.x} ${midY.toFixed(1)}, ${p1.x} ${p1.y}`;
    }
    return `<path d="${d}" fill="none" stroke="${g.color}" stroke-width="2.4" stroke-opacity="0.72" stroke-linecap="round"></path>`;
  }).join('');

  return `
    <div class="vs-harm-flow-stage">
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;min-width:560px;height:auto;display:block;user-select:none;" role="img" aria-label="Visualizador de Paralelos dos Evangelhos">
        ${GOSPEL_META.map((g) => `
          <text x="${LANE_X[g.key]}" y="16" text-anchor="middle" font-size="11" font-weight="900" fill="${g.color}">${g.abbr}</text>
          <line x1="${LANE_X[g.key]}" y1="22" x2="${LANE_X[g.key]}" y2="${H - 10}" stroke="${g.color}" stroke-opacity="0.12" stroke-width="1"></line>
        `).join('')}
        <text x="${LABEL_X}" y="16" font-size="11" font-weight="800" fill="var(--text-muted,#64748b)">PERÍCOPE / EVENTO (toque para abrir referências)</text>
        ${curvesHtml}
        ${nodesHtml.join('')}
      </svg>
    </div>
    <div style="font-size:11.5px;color:var(--text-muted);margin-top:4px;">
      Pontos centrais = eventos compartilhados (convergência); desvios laterais = ramificações exclusivas de cada Evangelho.
    </div>
  `;
}

export function renderHarmonyTab(containerEl, {
  onNavigateVerse = null,
  docked = false,
  registerTopControls = null,
  syncTopControls = null
} = {}) {
  if (!containerEl) return () => {};
  ensureHarmonyStyles();

  let listMode = 'detailed'; // 'detailed' | 'essential'
  let viewMode = 'flow'; // 'flow' | 'table'
  let activePeriod = 'all';
  let activeCoverage = 'all';
  let searchQuery = '';
  let selectedIdx = 0;
  let destroyed = false;

  function notifyTopControls(rebuildDropdown = true) {
    if (docked && typeof syncTopControls === 'function') {
      syncTopControls({ rebuildDropdown });
    }
  }

  function hasActiveFilters() {
    return Boolean(activePeriod !== 'all' || activeCoverage !== 'all' || searchQuery.trim());
  }

  function buildControlsHtml() {
    const coreCount = HARMONY_EVENTS.filter((e) => e.core).length;
    return `
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Harmonia Sinótica &amp; Paralelos</span>
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${listMode === 'detailed' ? ' is-active' : ''}" data-harm-list="detailed" style="padding:3px 9px;font-size:11.2px;">Detalhada (${HARMONY_EVENTS.length})</button>
            <button type="button" class="vs-chip-btn${listMode === 'essential' ? ' is-active' : ''}" data-harm-list="essential" style="padding:3px 9px;font-size:11.2px;">Essencial (${coreCount})</button>
          </div>
        </div>

        <div class="vs-controls-grid">
          <select class="vs-select" id="vs-harm-period" aria-label="Filtrar por período">
            ${HARMONY_PERIODS.map((p) => `<option value="${p.id}" ${p.id === activePeriod ? 'selected' : ''}>${escapeHtml(p.label)}</option>`).join('')}
          </select>
          <input type="search" class="vs-select" id="vs-harm-search" value="${escapeHtml(searchQuery)}" placeholder="Buscar evento..." autocomplete="off" />
        </div>

        <div class="vs-seg-row" style="justify-content:space-between;">
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${activeCoverage === 'all' ? ' is-active' : ''}" data-harm-cov="all" style="padding:3px 9px;font-size:11.5px;">Todos</button>
            <button type="button" class="vs-chip-btn${activeCoverage === 'all4' ? ' is-active' : ''}" data-harm-cov="all4" style="padding:3px 9px;font-size:11.5px;">4 Evangelhos</button>
            <button type="button" class="vs-chip-btn${activeCoverage === 'synoptic' ? ' is-active' : ''}" data-harm-cov="synoptic" style="padding:3px 9px;font-size:11.5px;">Sinóticos</button>
            <button type="button" class="vs-chip-btn${activeCoverage === 'unique' ? ' is-active' : ''}" data-harm-cov="unique" style="padding:3px 9px;font-size:11.5px;">Exclusivos</button>
          </div>
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${viewMode === 'flow' ? ' is-active' : ''}" data-harm-view="flow" style="padding:4px 9px;font-size:11.5px;">&#128256; Fluxo Visual</button>
            <button type="button" class="vs-chip-btn${viewMode === 'table' ? ' is-active' : ''}" data-harm-view="table" style="padding:4px 9px;font-size:11.5px;">&#128203; Tabela</button>
            ${hasActiveFilters() ? '<button type="button" class="vs-chip-btn" id="vs-harm-clear-flt" style="padding:4px 9px;font-size:11.5px;">Limpar</button>' : ''}
          </div>
        </div>
      </section>
    `;
  }

  function bindControls(scopeRoot, { isDropdown = false } = {}) {
    if (!scopeRoot) return;
    scopeRoot.querySelectorAll('[data-harm-list]').forEach((btn) => {
      btn.addEventListener('click', () => {
        listMode = btn.getAttribute('data-harm-list') || 'detailed';
        selectedIdx = 0;
        notifyTopControls(true);
        render();
      });
    });

    scopeRoot.querySelector('#vs-harm-period')?.addEventListener('change', (ev) => {
      activePeriod = ev.target.value || 'all';
      selectedIdx = 0;
      notifyTopControls(true);
      render();
    });

    scopeRoot.querySelector('#vs-harm-search')?.addEventListener('input', (ev) => {
      searchQuery = ev.target.value || '';
      selectedIdx = 0;
      if (isDropdown) {
        notifyTopControls(false);
        render();
      } else {
        render();
        const inp = containerEl.querySelector('#vs-harm-search');
        if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
      }
    });

    scopeRoot.querySelectorAll('[data-harm-cov]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCoverage = btn.getAttribute('data-harm-cov') || 'all';
        selectedIdx = 0;
        notifyTopControls(true);
        render();
      });
    });

    scopeRoot.querySelectorAll('[data-harm-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        viewMode = btn.getAttribute('data-harm-view') || 'flow';
        notifyTopControls(true);
        render();
      });
    });

    scopeRoot.querySelector('#vs-harm-clear-flt')?.addEventListener('click', () => {
      activePeriod = 'all';
      activeCoverage = 'all';
      searchQuery = '';
      selectedIdx = 0;
      notifyTopControls(true);
      render();
    });
  }

  if (docked && typeof registerTopControls === 'function') {
    registerTopControls({
      getLabel: () => {
        const viewLbl = viewMode === 'table' ? 'Tabela' : 'Fluxo';
        if (searchQuery.trim()) return `Busca: "${searchQuery.trim()}" • ${viewLbl}`;
        const covLabels = { all4: '4 Ev.', synoptic: 'Sinóticos', unique: 'Exclusivos' };
        const parts = [];
        if (activePeriod !== 'all') {
          const pObj = HARMONY_PERIODS.find((p) => p.id === activePeriod);
          parts.push(pObj ? pObj.label.split(' ')[0] : activePeriod);
        } else {
          parts.push(listMode === 'essential' ? 'Essencial' : 'Detalhada');
        }
        if (activeCoverage !== 'all' && covLabels[activeCoverage]) {
          parts.push(covLabels[activeCoverage]);
        }
        parts.push(viewLbl);
        return parts.join(' • ');
      },
      hasDot: () => Boolean(
        listMode !== 'detailed' ||
        viewMode !== 'flow' ||
        activePeriod !== 'all' ||
        activeCoverage !== 'all' ||
        searchQuery.trim()
      ),
      buildHtml: buildControlsHtml,
      bind: (slotEl) => bindControls(slotEl, { isDropdown: true })
    });
  }

  function render() {
    if (destroyed || !containerEl) return;

    const baseList = listMode === 'essential'
      ? HARMONY_EVENTS.filter((e) => e.core)
      : HARMONY_EVENTS;

    const qNorm = normalizeWordKey(searchQuery);
    const filtered = baseList.filter((ev) => {
      if (activePeriod !== 'all' && ev.period !== activePeriod) return false;
      if (activeCoverage !== 'all' && getCoverageType(ev).id !== activeCoverage) return false;
      if (qNorm && !normalizeWordKey(ev.title).includes(qNorm)) return false;
      return true;
    });

    if (selectedIdx >= filtered.length) selectedIdx = 0;
    const selEv = filtered[selectedIdx] || null;

    const cellHtml = (bookNum, ref) => ref
      ? `<button type="button" class="vs-harm-ref" data-harm-jump="${bookNum}:${ref.ch}:${ref.v}">${escapeHtml(ref.label)}</button>`
      : '<span class="vs-harm-empty">—</span>';

    containerEl.innerHTML = `
      ${docked ? '' : buildControlsHtml()}

      ${viewMode === 'flow' && selEv ? `
        <section class="vs-card" style="border:1.5px solid var(--accent,#2561a0);">
          <div class="vs-card-head">
            <div>
              <div style="font-size:15px;font-weight:900;">${escapeHtml(selEv.title)}</div>
              <span class="vs-harm-tag" style="background:${getCoverageType(selEv).color};">${escapeHtml(getCoverageType(selEv).label)}</span>
            </div>
          </div>
          <div class="vs-seg-row">
            ${GOSPEL_META.map((g) => selEv[g.key]
              ? `<button type="button" class="vs-chip-btn is-active" data-harm-jump="${g.book}:${selEv[g.key].ch}:${selEv[g.key].v}" style="background:${g.color};border-color:${g.color};">&#128214; ${g.name} ${escapeHtml(selEv[g.key].label)}</button>`
              : `<span class="vs-chip-btn" style="opacity:0.4;cursor:default;">${g.name}: —</span>`
            ).join('')}
          </div>
        </section>
      ` : ''}

      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">${viewMode === 'flow' ? 'Fluxo Paralelo dos Evangelhos' : 'Matriz Comparativa'} (${filtered.length} evento(s))</span>
          ${docked && hasActiveFilters() ? '<button type="button" class="vs-chip-btn" id="vs-harm-clear-inline">Limpar filtro</button>' : ''}
        </div>
        ${viewMode === 'flow'
          ? buildParallelsFlowSvgHtml(filtered, selectedIdx)
          : `
            <div class="vs-harm-table-wrap">
              <table class="vs-harm-table">
                <thead>
                  <tr>
                    <th>Evento / Perícope</th>
                    <th>Mateus</th>
                    <th>Marcos</th>
                    <th>Lucas</th>
                    <th>João</th>
                  </tr>
                </thead>
                <tbody>
                  ${filtered.map((ev) => {
                    const cov = getCoverageType(ev);
                    return `
                      <tr>
                        <td>
                          <div style="font-weight:700;">${escapeHtml(ev.title)}</div>
                          <span class="vs-harm-tag" style="background:${cov.color};">${escapeHtml(cov.label)}</span>
                        </td>
                        <td>${cellHtml(40, ev.mt)}</td>
                        <td>${cellHtml(41, ev.mc)}</td>
                        <td>${cellHtml(42, ev.lc)}</td>
                        <td>${cellHtml(43, ev.jo)}</td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          `}
      </section>
    `;

    if (!docked) {
      bindControls(containerEl, { isDropdown: false });
    } else {
      containerEl.querySelector('#vs-harm-clear-inline')?.addEventListener('click', () => {
        activePeriod = 'all';
        activeCoverage = 'all';
        searchQuery = '';
        selectedIdx = 0;
        notifyTopControls(true);
        render();
      });
    }

    containerEl.querySelectorAll('[data-harm-sel]').forEach((el) => {
      el.addEventListener('click', () => {
        selectedIdx = Number(el.getAttribute('data-harm-sel')) || 0;
        render();
      });
    });

    containerEl.querySelectorAll('[data-harm-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [book, chapter, verse] = (btn.getAttribute('data-harm-jump') || '').split(':').map(Number);
        if (book > 0 && chapter > 0 && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book, chapter, verse: verse || 1 });
        }
      });
    });
  }

  render();
  return () => { destroyed = true; };
}

// FIM visual-studio-harmony.js

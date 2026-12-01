import { normalizeWordKey } from '../formats/analytics-service.js';
import { escapeHtml } from './visual-studio-renderers.js';

const LEADER_CATEGORIES = [
  { id: 'all', label: 'Todos', color: '#2561a0' },
  { id: 'kings_jewish', label: 'Reis de Israel & Judá', color: '#2563eb' },
  { id: 'judges', label: 'Juízes & Líderes (AT)', color: '#0d9488' },
  { id: 'postexile', label: 'Pós-Exílicos (AT)', color: '#059669' },
  { id: 'gentile', label: 'Reis Gentios (AT)', color: '#d97706' },
  { id: 'herod', label: 'Dinastia Herodiana (NT)', color: '#7c3aed' },
  { id: 'roman', label: 'Império & Governadores (NT)', color: '#e11d48' }
];

const RATING_META = {
  good: { label: 'Fiel', color: '#059669' },
  mixed: { label: 'Misto', color: '#d97706' },
  bad: { label: 'Infiel', color: '#e11d48' },
  secular: { label: 'Histórico', color: '#64748b' }
};

const LEADERS_DATA = [
  // ==================== REINO UNIDO (AT) ====================
  { cat: 'kings_jewish', nation: 'Reino Unido', name: 'Saul', period: 'c. 1050–1010 a.C.', duration: '40 anos', rating: 'mixed', prophet: 'Samuel', ref: { book: 9, ch: 10, v: 1, lbl: '1Sm 10:1' }, note: 'Primeiro rei de Israel; começou com vitórias, mas caiu por desobediência.' },
  { cat: 'kings_jewish', nation: 'Israel (Norte)', name: 'Isbosete (Esbaal)', period: 'c. 1010–1008 a.C.', duration: '2 anos', rating: 'bad', prophet: '—', ref: { book: 10, ch: 2, v: 10, lbl: '2Sm 2:10' }, note: 'Filho de Saul proclamado rei sobre as tribos do norte por Abner.' },
  { cat: 'kings_jewish', nation: 'Reino Unido', name: 'Davi', period: 'c. 1010–970 a.C.', duration: '40 anos', rating: 'good', prophet: 'Natã, Gade', ref: { book: 10, ch: 5, v: 4, lbl: '2Sm 5:4' }, note: '7 anos em Hebrom e 33 em Jerusalém; recebeu a Aliança Davídica eterna.' },
  { cat: 'kings_jewish', nation: 'Reino Unido', name: 'Salomão', period: 'c. 970–930 a.C.', duration: '40 anos', rating: 'mixed', prophet: 'Natã, Aías', ref: { book: 11, ch: 3, v: 9, lbl: '1Rs 3:9' }, note: 'Construiu o Primeiro Templo; na velhice desviou-se para a idolatria.' },

  // ==================== REINO DO SUL — JUDÁ (20) ====================
  { cat: 'kings_jewish', nation: 'Judá (Sul)', name: 'Roboão', period: '930–913 a.C.', duration: '17 anos', rating: 'bad', prophet: 'Semaías', ref: { book: 11, ch: 12, v: 1, lbl: '1Rs 12:1' }, note: 'Sua dureza fiscal provocou a separação das 10 tribos do Norte.' },
  { cat: 'kings_jewish', nation: 'Judá (Sul)', name: 'Abias (Abião)', period: '913–910 a.C.', duration: '3 anos', rating: 'bad', prophet: 'Ido', ref: { book: 11, ch: 15, v: 1, lbl: '1Rs 15:1–3' }, note: 'Venceu Jeroboão em batalha (2Cr 13), mas manteve os pecados do pai.' },
  { cat: 'kings_jewish', nation: 'Judá (Sul)', name: 'Asa', period: '910–869 a.C.', duration: '41 anos', rating: 'good', prophet: 'Azarias, Hanani', ref: { book: 11, ch: 15, v: 11, lbl: '1Rs 15:11' }, note: 'Removeu ídolos e promoveu grande reforma religiosa em Judá.' },
  { cat: 'kings_jewish', nation: 'Judá (Sul)', name: 'Josafá', period: '872–848 a.C.', duration: '25 anos', rating: 'good', prophet: 'Micaías, Jeú, Jaaziel', ref: { book: 14, ch: 17, v: 3, lbl: '2Cr 17:3' }, note: 'Enviou levitas para ensinar a Lei; errou ao fazer aliança com Acabe.' },
  { cat: 'kings_jewish', nation: 'Judá (Sul)', name: 'Jeorão (Jorão)', period: '848–841 a.C.', duration: '8 anos', rating: 'bad', prophet: 'Elias (carta)', ref: { book: 14, ch: 21, v: 5, lbl: '2Cr 21:5–12' }, note: 'Casou-se com Atalia, filha de Acabe, e matou seus próprios irmãos.' },
  { cat: 'kings_jewish', nation: 'Judá (Sul)', name: 'Acazias (Judá)', period: '841 a.C.', duration: '1 ano', rating: 'bad', prophet: 'Eliseu', ref: { book: 12, ch: 8, v: 26, lbl: '2Rs 8:26' }, note: 'Seguiu os caminhos da casa de Acabe e foi morto na revolta de Jeú.' },
  { cat: 'kings_jewish', nation: 'Judá (Sul)', name: 'Atalia (Rainha)', period: '841–835 a.C.', duration: '6 anos', rating: 'bad', prophet: 'Joiada (sac.)', ref: { book: 12, ch: 11, v: 1, lbl: '2Rs 11:1–3' }, note: 'Usurpou o trono e tentou exterminar a descendência real de Davi.' },
  { cat: 'kings_jewish', nation: 'Judá (Sul)', name: 'Joás (Judá)', period: '835–796 a.C.', duration: '40 anos', rating: 'mixed', prophet: 'Zacarias (f. Joiada)', ref: { book: 12, ch: 12, v: 2, lbl: '2Rs 12:2' }, note: 'Restaurou o Templo sob Joiada; após a morte do sacerdote caiu em idolatria.' },
  { cat: 'kings_jewish', nation: 'Judá (Sul)', name: 'Amazias', period: '796–767 a.C.', duration: '29 anos', rating: 'mixed', prophet: 'Profeta anônimo', ref: { book: 14, ch: 25, v: 1, lbl: '2Cr 25:1–2' }, note: 'Venceu Edom, mas passou a adorar os deuses dos edomitas.' },
  { cat: 'kings_jewish', nation: 'Judá (Sul)', name: 'Uzias (Azarias)', period: '792–740 a.C.', duration: '52 anos', rating: 'good', prophet: 'Isaías, Amós', ref: { book: 14, ch: 26, v: 4, lbl: '2Cr 26:4' }, note: 'Reinado próspero; no fim, o orgulho o levou a queimar incenso no Templo.' },
  { cat: 'kings_jewish', nation: 'Judá (Sul)', name: 'Jotão', period: '750–735 a.C.', duration: '16 anos', rating: 'good', prophet: 'Isaías, Miqueias', ref: { book: 14, ch: 27, v: 2, lbl: '2Cr 27:1–2' }, note: 'Fortaleceu Judá e andou reto diante do Senhor.' },
  { cat: 'kings_jewish', nation: 'Judá (Sul)', name: 'Acaz', period: '735–715 a.C.', duration: '16 anos', rating: 'bad', prophet: 'Isaías, Miqueias', ref: { book: 12, ch: 16, v: 2, lbl: '2Rs 16:2' }, note: 'Fechou o Templo, sacrificou filhos no vale de Hinom e buscou a Assíria.' },
  { cat: 'kings_jewish', nation: 'Judá (Sul)', name: 'Ezequias', period: '715–686 a.C.', duration: '29 anos', rating: 'good', prophet: 'Isaías, Miqueias', ref: { book: 12, ch: 18, v: 5, lbl: '2Rs 18:5' }, note: 'Reabriu o Templo, celebrou a Páscoa e viu o livramento contra Senaqueribe.' },
  { cat: 'kings_jewish', nation: 'Judá (Sul)', name: 'Manassés', period: '697–642 a.C.', duration: '55 anos', rating: 'bad', prophet: 'Profetas anônimos', ref: { book: 14, ch: 33, v: 12, lbl: '2Cr 33:12–13' }, note: 'Reinado mais longo e idólatra de Judá; arrependeu-se no cativeiro.' },
  { cat: 'kings_jewish', nation: 'Judá (Sul)', name: 'Amom', period: '642–640 a.C.', duration: '2 anos', rating: 'bad', prophet: 'Sofonias', ref: { book: 12, ch: 21, v: 19, lbl: '2Rs 21:19–22' }, note: 'Seguiu a idolatria inicial de Manassés; foi assassinado por servos.' },
  { cat: 'kings_jewish', nation: 'Judá (Sul)', name: 'Josias', period: '640–609 a.C.', duration: '31 anos', rating: 'good', prophet: 'Jeremias, Sofonias, Hulda', ref: { book: 12, ch: 22, v: 2, lbl: '2Rs 22:2' }, note: 'Encontrou o Livro da Lei e liderou o maior avivamento de Judá.' },
  { cat: 'kings_jewish', nation: 'Judá (Sul)', name: 'Jeoacaz (Judá)', period: '609 a.C.', duration: '3 meses', rating: 'bad', prophet: 'Jeremias', ref: { book: 12, ch: 23, v: 31, lbl: '2Rs 23:31–33' }, note: 'Deposto pelo faraó Neco II e levado cativo para o Egito.' },
  { cat: 'kings_jewish', nation: 'Judá (Sul)', name: 'Jeoaquim (Eliaquim)', period: '609–598 a.C.', duration: '11 anos', rating: 'bad', prophet: 'Jeremias, Habacuque', ref: { book: 24, ch: 36, v: 23, lbl: 'Jr 36:23' }, note: 'Queimou o rolo das profecias de Jeremias; vassalo da Babilônia.' },
  { cat: 'kings_jewish', nation: 'Judá (Sul)', name: 'Joaquim (Jeconias)', period: '598–597 a.C.', duration: '3 meses e 10 dias', rating: 'bad', prophet: 'Jeremias, Ezequiel', ref: { book: 12, ch: 24, v: 8, lbl: '2Rs 24:8–15' }, note: 'Levado para a Babilônia na 2ª deportação; liberto depois por Evil-Merodaque.' },
  { cat: 'kings_jewish', nation: 'Judá (Sul)', name: 'Zedequias (Matanias)', period: '597–586 a.C.', duration: '11 anos', rating: 'bad', prophet: 'Jeremias, Ezequiel', ref: { book: 12, ch: 25, v: 1, lbl: '2Rs 25:1–7' }, note: 'Último rei de Judá; Jerusalém e o Templo foram destruídos em 586 a.C.' },

  // ==================== REINO DO NORTE — ISRAEL (19) ====================
  { cat: 'kings_jewish', nation: 'Israel (Norte)', name: 'Jeroboão I', period: '930–909 a.C.', duration: '22 anos', rating: 'bad', prophet: 'Aías', ref: { book: 11, ch: 12, v: 28, lbl: '1Rs 12:28' }, note: 'Erigiu bezerros de ouro em Betel e Dã (pecado padrão do Norte).' },
  { cat: 'kings_jewish', nation: 'Israel (Norte)', name: 'Nadabe', period: '909–908 a.C.', duration: '2 anos', rating: 'bad', prophet: '—', ref: { book: 11, ch: 15, v: 25, lbl: '1Rs 15:25–27' }, note: 'Filho de Jeroboão; morto por Baasa durante o cerco a Gibetom.' },
  { cat: 'kings_jewish', nation: 'Israel (Norte)', name: 'Baasa', period: '908–886 a.C.', duration: '24 anos', rating: 'bad', prophet: 'Jeú (f. Hanani)', ref: { book: 11, ch: 15, v: 33, lbl: '1Rs 15:33–34' }, note: 'Exterminou a casa de Jeroboão, mas manteve sua idolatria.' },
  { cat: 'kings_jewish', nation: 'Israel (Norte)', name: 'Elá', period: '886–885 a.C.', duration: '2 anos', rating: 'bad', prophet: '—', ref: { book: 11, ch: 16, v: 8, lbl: '1Rs 16:8–10' }, note: 'Assassinado embriagado em Tirza por seu comandante Zinri.' },
  { cat: 'kings_jewish', nation: 'Israel (Norte)', name: 'Zinri', period: '885 a.C.', duration: '7 dias', rating: 'bad', prophet: '—', ref: { book: 11, ch: 16, v: 15, lbl: '1Rs 16:15–18' }, note: 'Reinado mais curto da Bíblia; incendiou o palácio sobre si mesmo.' },
  { cat: 'kings_jewish', nation: 'Israel (Norte)', name: 'Onri', period: '885–874 a.C.', duration: '12 anos', rating: 'bad', prophet: '—', ref: { book: 11, ch: 16, v: 24, lbl: '1Rs 16:24' }, note: 'Fundou Samaria como capital definitiva do Reino do Norte.' },
  { cat: 'kings_jewish', nation: 'Israel (Norte)', name: 'Acabe', period: '874–853 a.C.', duration: '22 anos', rating: 'bad', prophet: 'Elias, Micaías', ref: { book: 11, ch: 16, v: 30, lbl: '1Rs 16:30' }, note: 'Casado com Jezabel; promoveu o culto a Baal confrontado por Elias.' },
  { cat: 'kings_jewish', nation: 'Israel (Norte)', name: 'Acazias (Israel)', period: '853–852 a.C.', duration: '2 anos', rating: 'bad', prophet: 'Elias', ref: { book: 12, ch: 1, v: 2, lbl: '2Rs 1:2–4' }, note: 'Consultou Baal-Zebube de Ecrom após cair do terraço.' },
  { cat: 'kings_jewish', nation: 'Israel (Norte)', name: 'Jorão (Israel)', period: '852–841 a.C.', duration: '12 anos', rating: 'bad', prophet: 'Eliseu', ref: { book: 12, ch: 3, v: 1, lbl: '2Rs 3:1–3' }, note: 'Último da dinastia de Onri; morto por Jeú em Jezreel.' },
  { cat: 'kings_jewish', nation: 'Israel (Norte)', name: 'Jeú', period: '841–814 a.C.', duration: '28 anos', rating: 'mixed', prophet: 'Eliseu', ref: { book: 12, ch: 10, v: 28, lbl: '2Rs 10:28–31' }, note: 'Exterminou o culto a Baal, mas manteve os bezerros de Jeroboão.' },
  { cat: 'kings_jewish', nation: 'Israel (Norte)', name: 'Jeoacaz (Israel)', period: '814–798 a.C.', duration: '17 anos', rating: 'bad', prophet: 'Eliseu', ref: { book: 12, ch: 13, v: 1, lbl: '2Rs 13:1–4' }, note: 'Oprimido pela Síria; clamou a Deus e recebeu alívio parcial.' },
  { cat: 'kings_jewish', nation: 'Israel (Norte)', name: 'Jeoás (Israel)', period: '798–782 a.C.', duration: '16 anos', rating: 'bad', prophet: 'Eliseu', ref: { book: 12, ch: 13, v: 10, lbl: '2Rs 13:10–19' }, note: 'Visitou Eliseu no leito de morte e venceu a Síria três vezes.' },
  { cat: 'kings_jewish', nation: 'Israel (Norte)', name: 'Jeroboão II', period: '793–753 a.C.', duration: '41 anos', rating: 'bad', prophet: 'Amós, Oseias, Jonas', ref: { book: 12, ch: 14, v: 25, lbl: '2Rs 14:25' }, note: 'Auge territorial e econômico do Norte, mas profunda injustiça social.' },
  { cat: 'kings_jewish', nation: 'Israel (Norte)', name: 'Zacarias (Israel)', period: '753–752 a.C.', duration: '6 meses', rating: 'bad', prophet: 'Oseias', ref: { book: 12, ch: 15, v: 8, lbl: '2Rs 15:8–10' }, note: 'Último da dinastia de Jeú (4ª geração); morto por Salum.' },
  { cat: 'kings_jewish', nation: 'Israel (Norte)', name: 'Salum', period: '752 a.C.', duration: '1 mês', rating: 'bad', prophet: '—', ref: { book: 12, ch: 15, v: 13, lbl: '2Rs 15:13–14' }, note: 'Assassinou Zacarias e foi morto um mês depois por Menaém.' },
  { cat: 'kings_jewish', nation: 'Israel (Norte)', name: 'Menaém', period: '752–742 a.C.', duration: '10 anos', rating: 'bad', prophet: 'Oseias', ref: { book: 12, ch: 15, v: 17, lbl: '2Rs 15:17–20' }, note: 'Pagou pesado tributo a Pul (Tiglate-Pileser III) da Assíria.' },
  { cat: 'kings_jewish', nation: 'Israel (Norte)', name: 'Pecaías', period: '742–740 a.C.', duration: '2 anos', rating: 'bad', prophet: '—', ref: { book: 12, ch: 15, v: 23, lbl: '2Rs 15:23–25' }, note: 'Filho de Menaém; morto no palácio por seu capitão Peca.' },
  { cat: 'kings_jewish', nation: 'Israel (Norte)', name: 'Peca', period: '740–732 a.C.', duration: '20 anos', rating: 'bad', prophet: 'Odede, Isaías', ref: { book: 12, ch: 15, v: 27, lbl: '2Rs 15:27–29' }, note: 'Uniu-se à Síria contra Judá; perdeu a Galileia para a Assíria.' },
  { cat: 'kings_jewish', nation: 'Israel (Norte)', name: 'Oseias (rei)', period: '732–722 a.C.', duration: '9 anos', rating: 'bad', prophet: 'Oseias', ref: { book: 12, ch: 17, v: 6, lbl: '2Rs 17:1–6' }, note: 'Último rei do Norte; Samaria caiu diante da Assíria em 722 a.C.' },

  // ==================== JUÍZES & LÍDERES PRÉ-MONÁRQUICOS (AT) ====================
  { cat: 'judges', nation: 'Israel (Êxodo)', name: 'Moisés', period: 'c. 1446–1406 a.C.', duration: '40 anos', rating: 'good', prophet: 'O próprio', ref: { book: 2, ch: 3, v: 10, lbl: 'Êx 3:10' }, note: 'Libertador, legislador e mediador da Antiga Aliança no Sinai.' },
  { cat: 'judges', nation: 'Israel (Conquista)', name: 'Josué', period: 'c. 1406–1375 a.C.', duration: '≈ 30 anos', rating: 'good', prophet: '—', ref: { book: 6, ch: 1, v: 1, lbl: 'Js 1:1–9' }, note: 'Conduziu Israel na travessia do Jordão e repartição de Canaã.' },
  { cat: 'judges', nation: 'Israel (Juízes)', name: 'Otniel', period: 'Período dos Juízes', duration: '40 anos de paz', rating: 'good', prophet: '—', ref: { book: 7, ch: 3, v: 9, lbl: 'Jz 3:9–11' }, note: 'Primeiro juiz; libertou Israel de Cusã-Risataim da Mesopotâmia.' },
  { cat: 'judges', nation: 'Israel (Juízes)', name: 'Eúde', period: 'Período dos Juízes', duration: '80 anos de paz', rating: 'good', prophet: '—', ref: { book: 7, ch: 3, v: 15, lbl: 'Jz 3:15–30' }, note: 'Juiz canhoto de Benjamim que libertou Israel de Eglom, rei de Moabe.' },
  { cat: 'judges', nation: 'Israel (Juízes)', name: 'Sangar', period: 'Período dos Juízes', duration: 'Não informado', rating: 'good', prophet: '—', ref: { book: 7, ch: 3, v: 31, lbl: 'Jz 3:31' }, note: 'Feriu 600 filisteus com uma aguilhada de bois.' },
  { cat: 'judges', nation: 'Israel (Juízes)', name: 'Débora (e Baraque)', period: 'Período dos Juízes', duration: '40 anos de paz', rating: 'good', prophet: 'A própria', ref: { book: 7, ch: 4, v: 4, lbl: 'Jz 4:4–9' }, note: 'Profetisa e juíza que liderou a vitória sobre Sísera e Jabim.' },
  { cat: 'judges', nation: 'Israel (Juízes)', name: 'Gideão (Jerubaal)', period: 'Período dos Juízes', duration: '40 anos de paz', rating: 'mixed', prophet: '—', ref: { book: 7, ch: 6, v: 11, lbl: 'Jz 6:11–16' }, note: 'Venceu Midiã com 300 homens; depois fez uma estola sacerdotal que virou laço.' },
  { cat: 'judges', nation: 'Israel (Siquém)', name: 'Abimeleque', period: 'Período dos Juízes', duration: '3 anos', rating: 'bad', prophet: 'Jotão (fábula)', ref: { book: 7, ch: 9, v: 22, lbl: 'Jz 9:1–22' }, note: 'Filho de Gideão que se autoproclamou rei matando 70 irmãos.' },
  { cat: 'judges', nation: 'Israel (Juízes)', name: 'Tola & Jair', period: 'Período dos Juízes', duration: '23 anos / 22 anos', rating: 'good', prophet: '—', ref: { book: 7, ch: 10, v: 1, lbl: 'Jz 10:1–5' }, note: 'Juízes menores que trouxeram estabilidade em Issacar e Gileade.' },
  { cat: 'judges', nation: 'Israel (Juízes)', name: 'Jefté', period: 'Período dos Juízes', duration: '6 anos', rating: 'mixed', prophet: '—', ref: { book: 7, ch: 11, v: 1, lbl: 'Jz 11:1–33' }, note: 'Libertou Gileade dos amonitas; conhecido por seu voto precipitado.' },
  { cat: 'judges', nation: 'Israel (Juízes)', name: 'Ibsã, Elom & Abdom', period: 'Período dos Juízes', duration: '7 / 10 / 8 anos', rating: 'good', prophet: '—', ref: { book: 7, ch: 12, v: 8, lbl: 'Jz 12:8–15' }, note: 'Três juízes sucessivos em Belém, Zebulom e Efraim.' },
  { cat: 'judges', nation: 'Israel (Juízes)', name: 'Sansão', period: 'Período dos Juízes', duration: '20 anos', rating: 'mixed', prophet: '—', ref: { book: 7, ch: 13, v: 24, lbl: 'Jz 13:24–16:31' }, note: 'Nazireu dotado de força sobrenatural contra os filisteus.' },
  { cat: 'judges', nation: 'Israel (Siló)', name: 'Eli (Sumo Sacerdote)', period: 'c. 1100–1060 a.C.', duration: '40 anos', rating: 'mixed', prophet: 'Samuel', ref: { book: 9, ch: 4, v: 18, lbl: '1Sm 4:18' }, note: 'Julgou Israel por 40 anos, mas falhou em disciplinar seus filhos.' },
  { cat: 'judges', nation: 'Israel (Ramá)', name: 'Samuel', period: 'c. 1060–1020 a.C.', duration: 'Toda a vida', rating: 'good', prophet: 'O próprio', ref: { book: 9, ch: 7, v: 15, lbl: '1Sm 7:15–17' }, note: 'Último juiz e grande profeta; ungiu tanto Saul quanto Davi.' },

  // ==================== LÍDERES PÓS-EXÍLICOS (AT) ====================
  { cat: 'postexile', nation: 'Judá (Babilônia)', name: 'Gedalias', period: '586 a.C.', duration: 'Meses', rating: 'good', prophet: 'Jeremias', ref: { book: 12, ch: 25, v: 22, lbl: '2Rs 25:22–25' }, note: 'Governador nomeado por Nabucodonosor após a queda de Jerusalém; assassinado em Mispá.' },
  { cat: 'postexile', nation: 'Judá (Pérsia)', name: 'Zorobabel', period: 'c. 538–515 a.C.', duration: '≈ 20 anos', rating: 'good', prophet: 'Ageu, Zacarias', ref: { book: 37, ch: 1, v: 1, lbl: 'Ag 1:1; Ed 3:2' }, note: 'Governador da linhagem de Davi que liderou a reconstrução do Segundo Templo.' },
  { cat: 'postexile', nation: 'Judá (Pérsia)', name: 'Esdras (Escriba)', period: 'c. 458 a.C.', duration: 'Comissão real', rating: 'good', prophet: 'Malaquias (aprox.)', ref: { book: 15, ch: 7, v: 6, lbl: 'Ed 7:6–10' }, note: 'Sacerdote e escriba enviado por Artaxerxes para restaurar o ensino da Lei.' },
  { cat: 'postexile', nation: 'Judá (Pérsia)', name: 'Neemias', period: 'c. 445–432 a.C.', duration: '12+ anos', rating: 'good', prophet: 'Malaquias', ref: { book: 16, ch: 5, v: 14, lbl: 'Ne 5:14' }, note: 'Governador de Judá que reconstruiu os muros de Jerusalém em 52 dias.' },

  // ==================== REIS GENTIOS (AT) ====================
  { cat: 'gentile', nation: 'Salém (Canaã)', name: 'Melquisedeque', period: 'Época de Abraão', duration: 'Não informado', rating: 'good', prophet: 'Sacerdote de Deus', ref: { book: 1, ch: 14, v: 18, lbl: 'Gn 14:18–20' }, note: 'Rei de Salém e sacerdote do Deus Altíssimo; tipo de Cristo (Hb 7).' },
  { cat: 'gentile', nation: 'Egito', name: 'Sisaque (Sheshonq I)', period: 'c. 945–924 a.C.', duration: '21 anos', rating: 'secular', prophet: 'Semaías', ref: { book: 11, ch: 14, v: 25, lbl: '1Rs 14:25–26' }, note: 'Invadiu Judá no 5º ano de Roboão e saqueou os tesouros do Templo.' },
  { cat: 'gentile', nation: 'Egito', name: 'Faraó Neco II', period: '610–595 a.C.', duration: '15 anos', rating: 'secular', prophet: 'Jeremias', ref: { book: 12, ch: 23, v: 29, lbl: '2Rs 23:29–34' }, note: 'Enfrentou Josias em Megido e depôs Jeoacaz.' },
  { cat: 'gentile', nation: 'Tiro (Fenícia)', name: 'Hirão', period: 'c. 980–947 a.C.', duration: '34 anos', rating: 'secular', prophet: '—', ref: { book: 11, ch: 5, v: 1, lbl: '1Rs 5:1–12' }, note: 'Aliado de Davi e Salomão; forneceu cedros do Líbano e artífices para o Templo.' },
  { cat: 'gentile', nation: 'Síria (Arã)', name: 'Hazael', period: 'c. 842–800 a.C.', duration: '≈ 42 anos', rating: 'secular', prophet: 'Elias, Eliseu', ref: { book: 12, ch: 8, v: 13, lbl: '2Rs 8:12–15' }, note: 'Usurpou o trono de Damasco e oprimiu severamente Israel.' },
  { cat: 'gentile', nation: 'Assíria', name: 'Tiglate-Pileser III (Pul)', period: '745–727 a.C.', duration: '18 anos', rating: 'secular', prophet: 'Isaías', ref: { book: 12, ch: 15, v: 29, lbl: '2Rs 15:19,29' }, note: 'Iniciou as deportações das tribos do norte de Israel.' },
  { cat: 'gentile', nation: 'Assíria', name: 'Salmaneser V & Sargão II', period: '727–705 a.C.', duration: '5 / 17 anos', rating: 'secular', prophet: 'Isaías, Oseias', ref: { book: 12, ch: 17, v: 3, lbl: '2Rs 17:3–6; Is 20:1' }, note: 'Cercaram e destruíram Samaria (722 a.C.), encerrando o Reino do Norte.' },
  { cat: 'gentile', nation: 'Assíria', name: 'Senaqueribe', period: '705–681 a.C.', duration: '24 anos', rating: 'secular', prophet: 'Isaías', ref: { book: 12, ch: 18, v: 13, lbl: '2Rs 18:13–19:37' }, note: 'Cercou Jerusalém nos dias de Ezequias; teve 185 mil soldados feridos pelo Anjo.' },
  { cat: 'gentile', nation: 'Babilônia', name: 'Nabucodonosor II', period: '605–562 a.C.', duration: '43 anos', rating: 'secular', prophet: 'Jeremias, Daniel, Ezequiel', ref: { book: 27, ch: 1, v: 1, lbl: 'Dn 1:1; 4:34' }, note: 'Destruiu Jerusalém (586 a.C.); humilhado por 7 tempos até reconhecer o Altíssimo.' },
  { cat: 'gentile', nation: 'Babilônia', name: 'Belsazar (Corregente)', period: 'c. 553–539 a.C.', duration: '≈ 14 anos', rating: 'secular', prophet: 'Daniel', ref: { book: 27, ch: 5, v: 1, lbl: 'Dn 5:1–30' }, note: 'Viu a escrita na parede ("Mene, Mene, Tequel e Parsim") na noite da queda da Babilônia.' },
  { cat: 'gentile', nation: 'Pérsia', name: 'Ciro, o Grande', period: '559–530 a.C.', duration: '29 anos', rating: 'secular', prophet: 'Isaías (prof.), Daniel', ref: { book: 15, ch: 1, v: 1, lbl: 'Ed 1:1–4; Is 45:1' }, note: 'Conquistou a Babilônia (539 a.C.) e decretou o retorno dos judeus para reconstruir o Templo.' },
  { cat: 'gentile', nation: 'Pérsia', name: 'Dario I (o Grande)', period: '522–486 a.C.', duration: '36 anos', rating: 'secular', prophet: 'Ageu, Zacarias', ref: { book: 15, ch: 6, v: 1, lbl: 'Ed 6:1–15' }, note: 'Confirmou o decreto de Ciro e financiou a conclusão do Segundo Templo (516 a.C.).' },
  { cat: 'gentile', nation: 'Pérsia', name: 'Assuero (Xerxes I)', period: '486–465 a.C.', duration: '21 anos', rating: 'secular', prophet: '—', ref: { book: 17, ch: 1, v: 1, lbl: 'Et 1:1' }, note: 'Monarca persa do livro de Ester (reinava da Índia à Etiópia).' },
  { cat: 'gentile', nation: 'Pérsia', name: 'Artaxerxes I', period: '465–424 a.C.', duration: '41 anos', rating: 'secular', prophet: '—', ref: { book: 16, ch: 2, v: 1, lbl: 'Ne 2:1–8; Ed 7:1' }, note: 'Autorizou as missões de Esdras (458 a.C.) e Neemias (445 a.C.).' },

  // ==================== DINASTIA HERODIANA (NT) ====================
  { cat: 'herod', nation: 'Judeia (Roma)', name: 'Herodes, o Grande', period: '37–4 a.C.', duration: '33 anos', rating: 'bad', prophet: '—', ref: { book: 40, ch: 2, v: 1, lbl: 'Mt 2:1–16' }, note: 'Reformou o Segundo Templo; ordenou a matança dos meninos em Belém.' },
  { cat: 'herod', nation: 'Judeia e Samaria', name: 'Herodes Arquelau (Etnarca)', period: '4 a.C.–6 d.C.', duration: '10 anos', rating: 'bad', prophet: '—', ref: { book: 40, ch: 2, v: 22, lbl: 'Mt 2:22' }, note: 'Sua crueldade fez José levar Jesus para Nazaré da Galileia.' },
  { cat: 'herod', nation: 'Galileia e Pereia', name: 'Herodes Antipas (Tetrarca)', period: '4 a.C.–39 d.C.', duration: '43 anos', rating: 'bad', prophet: 'João Batista', ref: { book: 42, ch: 23, v: 7, lbl: 'Mc 6:14; Lc 23:7' }, note: 'Degolou João Batista e zombou de Jesus durante o julgamento.' },
  { cat: 'herod', nation: 'Itureia e Traconites', name: 'Herodes Filipe II (Tetrarca)', period: '4 a.C.–34 d.C.', duration: '38 anos', rating: 'secular', prophet: '—', ref: { book: 42, ch: 3, v: 1, lbl: 'Lc 3:1' }, note: 'Reconstruiu Cesareia de Filipe e Betsaida.' },
  { cat: 'herod', nation: 'Judeia e Galileia', name: 'Herodes Agripa I', period: '37–44 d.C.', duration: '7 anos', rating: 'bad', prophet: '—', ref: { book: 44, ch: 12, v: 1, lbl: 'At 12:1–23' }, note: 'Matou o apóstolo Tiago, prendeu Pedro e morreu ferido por um anjo em Cesareia.' },
  { cat: 'herod', nation: 'Norte da Palestina', name: 'Herodes Agripa II', period: '50–93 d.C.', duration: '≈ 43 anos', rating: 'secular', prophet: '—', ref: { book: 44, ch: 25, v: 13, lbl: 'At 25:13–26:32' }, note: 'Ouviu a defesa de Paulo em Cesareia ("por pouco me persuades a fazer-me cristão").' },

  // ==================== IMPERADORES & GOVERNADORES ROMANOS (NT) ====================
  { cat: 'roman', nation: 'Império Romano', name: 'César Augusto (Imperador)', period: '27 a.C.–14 d.C.', duration: '41 anos', rating: 'secular', prophet: '—', ref: { book: 42, ch: 2, v: 1, lbl: 'Lc 2:1' }, note: 'Decretou o recenseamento que levou José e Maria a Belém.' },
  { cat: 'roman', nation: 'Império Romano', name: 'Tibério César (Imperador)', period: '14–37 d.C.', duration: '23 anos', rating: 'secular', prophet: '—', ref: { book: 42, ch: 3, v: 1, lbl: 'Lc 3:1' }, note: 'Imperador durante todo o ministério público, morte e ressurreição de Jesus.' },
  { cat: 'roman', nation: 'Império Romano', name: 'Cláudio (Imperador)', period: '41–54 d.C.', duration: '13 anos', rating: 'secular', prophet: 'Ágabo', ref: { book: 44, ch: 11, v: 28, lbl: 'At 11:28; 18:2' }, note: 'Fome predita por Ágabo; expulsou os judeus de Roma (Áquila e Priscila).' },
  { cat: 'roman', nation: 'Império Romano', name: 'Nero (Imperador — "César")', period: '54–68 d.C.', duration: '14 anos', rating: 'bad', prophet: '—', ref: { book: 44, ch: 25, v: 11, lbl: 'At 25:11; Fp 4:22' }, note: 'O "César" a quem Paulo apelou; iniciou a perseguição imperial em Roma.' },
  { cat: 'roman', nation: 'Síria (Província)', name: 'Quirino (Legado / Governador)', period: 'c. 6–7 d.C. (e cargo ant.)', duration: 'Mandato imperial', rating: 'secular', prophet: '—', ref: { book: 42, ch: 2, v: 2, lbl: 'Lc 2:2' }, note: 'Governador romano da Síria citado no recenseamento do nascimento de Jesus.' },
  { cat: 'roman', nation: 'Judeia (Prefeito)', name: 'Pôncio Pilatos', period: '26–36 d.C.', duration: '10 anos', rating: 'bad', prophet: '—', ref: { book: 40, ch: 27, v: 2, lbl: 'Mt 27:2–26' }, note: 'Prefeito romano da Judeia; reconheceu a inocência de Jesus, mas o entregou à cruz.' },
  { cat: 'roman', nation: 'Chipre (Procônsul)', name: 'Sérgio Paulo', period: 'c. 46–48 d.C.', duration: 'Mandato senatorial', rating: 'good', prophet: '—', ref: { book: 44, ch: 13, v: 7, lbl: 'At 13:7–12' }, note: 'Procônsul de Chipre que creu na doutrina do Senhor na 1ª viagem de Paulo.' },
  { cat: 'roman', nation: 'Acaia (Procônsul)', name: 'Gálio', period: '51–52 d.C.', duration: '1–2 anos', rating: 'secular', prophet: '—', ref: { book: 44, ch: 18, v: 12, lbl: 'At 18:12–17' }, note: 'Procônsul em Corinto; recusou julgar questões religiosas internas e absolveu Paulo.' },
  { cat: 'roman', nation: 'Judeia (Procurador)', name: 'Antônio Félix', period: '52–59 d.C.', duration: '7 anos', rating: 'bad', prophet: '—', ref: { book: 44, ch: 24, v: 24, lbl: 'At 24:24–27' }, note: 'Manteve Paulo preso por 2 anos em Cesareia esperando suborno.' },
  { cat: 'roman', nation: 'Judeia (Procurador)', name: 'Pórcio Festo', period: '59–62 d.C.', duration: '3 anos', rating: 'secular', prophet: '—', ref: { book: 44, ch: 25, v: 1, lbl: 'At 25:1–12' }, note: 'Sucedeu Félix e enviou Paulo a Roma após sua apelação a César.' }
];

export function renderKingsTab(containerEl, { onNavigateVerse = null } = {}) {
  if (!containerEl) return;

  let activeCat = 'all';
  let activeNation = 'all';
  let searchQuery = '';

  const allNations = Array.from(new Set(LEADERS_DATA.map((x) => x.nation))).sort((a, b) => a.localeCompare(b));

  function render() {
    const qNorm = normalizeWordKey(searchQuery);
    const list = LEADERS_DATA.filter((k) => {
      if (activeCat !== 'all' && k.cat !== activeCat) return false;
      if (activeNation !== 'all' && k.nation !== activeNation) return false;
      if (qNorm) {
        const hay = normalizeWordKey(`${k.name} ${k.nation} ${k.prophet} ${k.note} ${k.period}`);
        if (!hay.includes(qNorm)) return false;
      }
      return true;
    });

    const catMap = new Map(LEADER_CATEGORIES.map((c) => [c.id, c]));

    containerEl.innerHTML = `
      <section class="vs-card">
        <div class="vs-card-title">Reis, Juízes, Líderes &amp; Governantes da Bíblia (${LEADERS_DATA.length})</div>
        <div class="vs-seg-row">
          ${LEADER_CATEGORIES.map((c) => {
            const cnt = c.id === 'all' ? LEADERS_DATA.length : LEADERS_DATA.filter((x) => x.cat === c.id).length;
            return `<button type="button" class="vs-chip-btn${activeCat === c.id ? ' is-active' : ''}" data-king-cat="${c.id}" style="padding:4px 9px;font-size:11.5px;">${escapeHtml(c.label)} (${cnt})</button>`;
          }).join('')}
        </div>
        <div class="vs-controls-grid">
          <select class="vs-select" id="vs-king-nation" aria-label="Filtrar por nação ou localidade">
            <option value="all" ${activeNation === 'all' ? 'selected' : ''}>Todas as nações / localidades</option>
            ${allNations.map((n) => `<option value="${escapeHtml(n)}" ${activeNation === n ? 'selected' : ''}>${escapeHtml(n)}</option>`).join('')}
          </select>
          <input type="text" class="vs-select" id="vs-king-search" value="${escapeHtml(searchQuery)}" placeholder="Buscar nome, profeta ou detalhe..." />
        </div>
      </section>

      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Exibindo ${list.length} governante(s)</span>
          <span style="font-size:11.5px;color:var(--text-muted);">toque na referência para abrir na Bíblia</span>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(265px,1fr));gap:9px;">
          ${list.map((k) => {
            const rt = RATING_META[k.rating] || RATING_META.secular;
            const cat = catMap.get(k.cat) || LEADER_CATEGORIES[0];
            return `
              <article style="padding:11px;border-radius:11px;border:1px solid var(--border,rgba(0,0,0,0.11));border-left:4px solid ${rt.color};background:var(--bg-app,#f7f5f0);display:flex;flex-direction:column;gap:5px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                  <strong style="font-size:14px;">${escapeHtml(k.name)}</strong>
                  <span style="padding:2px 7px;border-radius:999px;font-size:10.2px;font-weight:800;color:#fff;background:${rt.color};">${escapeHtml(rt.label)}</span>
                </div>
                <div style="font-size:11px;font-weight:800;color:${cat.color};">${escapeHtml(k.nation)} • ${escapeHtml(k.duration)}</div>
                <div style="font-size:11.5px;color:var(--text-muted);font-weight:600;">Período: ${escapeHtml(k.period)}</div>
                ${k.prophet && k.prophet !== '—' ? `<div style="font-size:11.8px;"><strong>Profetas / Contemporâneos:</strong> ${escapeHtml(k.prophet)}</div>` : ''}
                <div style="font-size:12px;color:var(--text-muted);line-height:1.38;">${escapeHtml(k.note)}</div>
                <div style="margin-top:auto;padding-top:4px;">
                  <button type="button" class="vs-chip-btn is-active" data-king-jump="${k.ref.book}:${k.ref.ch}:${k.ref.v}" style="padding:3px 8px;font-size:11.2px;">&#128214; ${escapeHtml(k.ref.lbl)}</button>
                </div>
              </article>
            `;
          }).join('') || '<div style="padding:18px;text-align:center;font-size:12.5px;color:var(--text-muted);">Nenhum governante encontrado para este filtro.</div>'}
        </div>
      </section>
    `;

    containerEl.querySelectorAll('[data-king-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCat = btn.getAttribute('data-king-cat') || 'all';
        render();
      });
    });

    containerEl.querySelector('#vs-king-nation')?.addEventListener('change', (ev) => {
      activeNation = ev.target.value || 'all';
      render();
    });

    containerEl.querySelector('#vs-king-search')?.addEventListener('input', (ev) => {
      searchQuery = ev.target.value || '';
      render();
      const inp = containerEl.querySelector('#vs-king-search');
      if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    });

    containerEl.querySelectorAll('[data-king-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [book, chapter, verse] = (btn.getAttribute('data-king-jump') || '').split(':').map(Number);
        if (book > 0 && chapter > 0 && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book, chapter, verse: verse || 1 });
        }
      });
    });
  }

  render();
}

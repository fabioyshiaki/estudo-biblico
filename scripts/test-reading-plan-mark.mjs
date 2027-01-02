// Teste da marcação do plano de leitura na Bíblia (Fabio, 02/01/2027):
// capítulos devidos marcados por referência, marcar como lido desativa,
// repetição futura do mesmo capítulo não é tocada.
import {
  dueReadingPlanEntries, readingPlanEntriesForChapter,
  setReadingPlanEntriesDone
} from '../www/js/formats/reading-plans-service.js';

let pass = 0; let fail = 0;
const check = (name, cond) => {
  if (cond) { pass += 1; } else { fail += 1; console.log('FALHOU:', name); }
};

const plan = {
  id: 'p1', title: 'Plano A',
  days: [
    { n: 1, date: '2027-01-01', items: [
      { book: 1, chapter: 1, done: true },
      { book: 1, chapter: 2, done: false } ] },
    { n: 2, date: '2027-01-02', items: [
      { book: 19, chapter: 1, done: false } ] },
    { n: 3, date: '2027-01-03', items: [
      { book: 1, chapter: 2, done: false } ] }
  ]
};
const plan2 = {
  id: 'p2', title: 'Plano B',
  days: [
    { n: 1, date: '2027-01-05', items: [
      { book: 40, chapter: 1, done: false },
      { book: 40, chapter: 2, done: false } ] },
    { n: 2, date: '2027-01-06', items: [
      { book: 40, chapter: 3, done: false } ] }
  ]
};

// Vencido + hoje entram; futuro não; lido não.
let due = dueReadingPlanEntries([plan], '2027-01-02');
check('devidos = Gn 2 (vencido) + Sl 1 (hoje)', due.length === 2
  && due[0].chapter === 2 && due[1].book === 19);
check('Gn 2 futuro não entra', readingPlanEntriesForChapter(
  [plan], 1, 2, '2027-01-02').length === 1);

// Sem vencido: próximo dia com leitura.
due = dueReadingPlanEntries([plan2], '2027-01-02');
check('sem vencido marca o próximo dia', due.length === 2
  && due.every((e) => e.dayN === 1));

// Marcar como lido desativa só a ocorrência devida.
const entries = readingPlanEntriesForChapter([plan], 1, 2, '2027-01-02');
const marked = setReadingPlanEntriesDone([plan], entries, true);
check('ocorrência devida marcada', marked[0].days[0].items[1].done === true);
check('repetição futura intacta', marked[0].days[2].items[0].done === false);
check('marcação some depois de marcar',
  readingPlanEntriesForChapter(marked, 1, 2, '2027-01-02').length === 0);

// Desfazer devolve a marcação.
const undone = setReadingPlanEntriesDone(marked, entries, false);
check('desfazer reativa', readingPlanEntriesForChapter(
  undone, 1, 2, '2027-01-02').length === 1);

// Mesmo capítulo em dois planos: as duas ocorrências devidas.
const plan3 = { id: 'p3', title: 'Plano C', days: [
  { n: 1, date: '2027-01-02', items: [{ book: 19, chapter: 1, done: false }] }
] };
check('dois planos, duas ocorrências', readingPlanEntriesForChapter(
  [plan, plan3], 19, 1, '2027-01-02').length === 2);

// Plano concluído: nada marcado.
const donePlan = { id: 'p4', title: 'Fim', days: [
  { n: 1, date: '2027-01-01', items: [{ book: 66, chapter: 22, done: true }] }
] };
check('concluído sem marcação',
  dueReadingPlanEntries([donePlan], '2027-01-02').length === 0);

console.log(`${pass}/${pass + fail} casos`);
process.exit(fail ? 1 : 0);

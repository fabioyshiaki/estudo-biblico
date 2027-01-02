/**
 * Motor dos Planos de Leitura Bíblica Flexíveis (N19 do Lote 12,
 * Fase 2, 19/12/2026).
 *
 * 4 geradores 100% locais e determinísticos sobre os 66 livros:
 *  1. Canônico — Bíblia inteira, só AT ou só NT em 30/90/180/365 dias;
 *  2. Cronológico — capítulos ordenados pela cronologia dos eventos
 *     do módulo EventosTheographic (ano do evento mais antigo de cada
 *     capítulo); capítulo sem evento entra por interpolação na tabela
 *     canônica (vizinhos canônicos com ano), declarado como Modelo.
 *     Sem o módulo instalado, degrada honestamente: gera na ordem
 *     canônica e grava o aviso no plano, sem fingir cronologia;
 *  3. Por Livro / Estudo — 1 ou mais livros escolhidos, capítulos
 *     por dia escolhidos;
 *  4. Sabedoria & Salmos — Salmos + Provérbios entrelaçados em
 *     30/60 dias.
 *
 * Flexibilidade sem culpa: "Recalcular a partir de hoje" mantém os
 * dias já lidos como histórico e redistribui os capítulos restantes
 * de forma equilibrada pelos dias que faltam, começando hoje. Nada
 * é marcado como atrasado, nada fica vermelho: o plano se ajusta à
 * vida, não o contrário.
 *
 * Persistência: localStorage `gobible_reading_plans_v1`
 * ({ plans: [...], activeId }), registrado na lista de chaves seguras
 * do backup consolidado (google-drive-backup-service.js). Os planos
 * são ferramenta que o Fabio abre quando quer — nenhum atalho de
 * leitura é criado na Bíblia nem na tela inicial.
 */
import { CANON_BOOKS, getBookName } from '../core/canon.js';
import {
  ensureTheographicEventsLoaded, getChapterChronologyRange,
  getEventsDatasetInfo
} from './events-service.js';

export const READING_PLANS_KEY = 'gobible_reading_plans_v1';

export const PLAN_KINDS = Object.freeze([
  { id: 'canonico', label: 'Canônico' },
  { id: 'diario', label: 'Percursos Diários' },
  { id: 'classicos', label: 'Clássicos e Temáticos' },
  { id: 'cronologico', label: 'Cronológico' },
  { id: 'por-livro', label: 'Por Livro / Estudo' },
  { id: 'sabedoria', label: 'Sabedoria & Salmos' },
  { id: 'personalizado', label: 'Meu Próprio Ritmo' },
  { id: 'importado', label: 'Importar Plano' }
]);

const BOOKS_66 = CANON_BOOKS.filter((b) => b.id >= 1 && b.id <= 66);

// ---------------------------------------------------------------------
// Datas locais (yyyy-mm-dd, sem fuso: dia civil do aparelho)
// ---------------------------------------------------------------------

export function toIsoDate(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysIso(iso, days) {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  const date = new Date(y || 2000, (m || 1) - 1, d || 1);
  date.setDate(date.getDate() + (Number(days) || 0));
  return toIsoDate(date);
}

export function formatIsoDatePt(iso) {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  if (!y || !m || !d) return '';
  return new Date(y, m - 1, d).toLocaleDateString('pt-BR', {
    weekday: 'short', day: '2-digit', month: 'short', year: 'numeric'
  });
}

function isValidIso(iso) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(iso || ''));
}

// ---------------------------------------------------------------------
// Sequências de capítulos por gerador (puras e determinísticas)
// ---------------------------------------------------------------------

/** Capítulos dos livros pedidos, na ordem canônica: [{book, chapter}]. */
export function chaptersForBooks(bookIds) {
  const wanted = new Set((Array.isArray(bookIds) ? bookIds : [])
    .map(Number).filter((id) => id >= 1 && id <= 66));
  const out = [];
  for (const book of BOOKS_66) {
    if (!wanted.has(book.id)) continue;
    for (let c = 1; c <= book.chapters; c += 1) {
      out.push({ book: book.id, chapter: c });
    }
  }
  return out;
}

export function canonicalChapters(scope = 'all') {
  const ids = BOOKS_66
    .filter((b) => scope === 'all'
      || (scope === 'at' && b.testament === 'AT')
      || (scope === 'nt' && b.testament === 'NT'))
    .map((b) => b.id);
  return chaptersForBooks(ids);
}

/**
 * Salmos (150) + Provérbios (31) entrelaçados proporcionalmente:
 * cada dia mistura os dois livros em vez de esgotar um e depois o
 * outro. Determinístico: ordena por (posição + 0,5) / total do livro.
 */
export function wisdomChapters() {
  const psalms = chaptersForBooks([19]);
  const proverbs = chaptersForBooks([20]);
  const tagged = [
    ...psalms.map((item, i) => ({ item, key: (i + 0.5) / psalms.length })),
    ...proverbs.map((item, i) => ({ item, key: (i + 0.5) / proverbs.length }))
  ];
  tagged.sort((a, b) => (a.key - b.key) || (a.item.book - b.item.book));
  return tagged.map((t) => t.item);
}

/**
 * Ordena os 1.189 capítulos pela cronologia dos eventos: ano do
 * evento mais antigo de cada capítulo (EventosTheographic). Capítulo
 * sem evento recebe ano interpolado entre os vizinhos canônicos com
 * ano (tabela canônica), para ficar perto dos vizinhos em vez de ir
 * para o fim. Empate de ano = ordem canônica. Devolve também quantos
 * capítulos tinham evento, para a tela declarar a cobertura.
 */
export async function chronologicalChapters() {
  const all = canonicalChapters('all');
  const ready = await ensureTheographicEventsLoaded().catch(() => false);
  if (!ready) {
    return { chapters: all, eventsAvailable: false, chaptersWithEvent: 0 };
  }
  const years = new Array(all.length).fill(null);
  let withEvent = 0;
  for (let i = 0; i < all.length; i += 1) {
    // Sequencial de propósito: depois da carga é só consulta ao mapa
    // em memória do módulo; 1.189 leituras locais, sem rede.
    const range = await getChapterChronologyRange(all[i].book, all[i].chapter)
      .catch(() => null);
    if (range && Number.isFinite(range.minYear)) {
      years[i] = range.minYear;
      withEvent += 1;
    }
  }
  if (!withEvent) {
    return { chapters: all, eventsAvailable: false, chaptersWithEvent: 0 };
  }
  // Interpolação linear pela posição canônica entre vizinhos com ano.
  const filled = years.slice();
  let prevIdx = -1;
  for (let i = 0; i < filled.length; i += 1) {
    if (filled[i] === null) continue;
    if (prevIdx === -1) {
      for (let j = 0; j < i; j += 1) filled[j] = filled[i];
    } else if (i - prevIdx > 1) {
      const y0 = filled[prevIdx];
      const y1 = filled[i];
      for (let j = prevIdx + 1; j < i; j += 1) {
        filled[j] = y0 + ((y1 - y0) * (j - prevIdx)) / (i - prevIdx);
      }
    }
    prevIdx = i;
  }
  for (let j = prevIdx + 1; j < filled.length; j += 1) {
    filled[j] = filled[prevIdx];
  }
  const ordered = all
    .map((item, i) => ({ item, year: filled[i], canonIdx: i }))
    .sort((a, b) => (a.year - b.year) || (a.canonIdx - b.canonIdx))
    .map((entry) => entry.item);
  return { chapters: ordered, eventsAvailable: true, chaptersWithEvent: withEvent };
}

/**
 * Distribui a sequência em `days` dias o mais equilibrado possível
 * (diferença máxima de 1 capítulo entre dias). Se houver menos
 * capítulos que dias, o plano fica com 1 capítulo por dia e termina
 * antes — declarado no plano, sem dias vazios escondidos.
 */
export function distributeChapters(chapters, days) {
  const list = Array.isArray(chapters) ? chapters : [];
  const wanted = Math.max(1, Math.floor(Number(days) || 1));
  const totalDays = Math.min(wanted, Math.max(1, list.length));
  const base = Math.floor(list.length / totalDays);
  const rest = list.length % totalDays;
  const out = [];
  let cursor = 0;
  for (let d = 0; d < totalDays; d += 1) {
    const size = base + (d < rest ? 1 : 0);
    out.push(list.slice(cursor, cursor + size));
    cursor += size;
  }
  return out;
}

function chunkChapters(chapters, perDay) {
  const size = Math.max(1, Math.floor(Number(perDay) || 1));
  const out = [];
  for (let i = 0; i < chapters.length; i += size) {
    out.push(chapters.slice(i, i + size));
  }
  return out.length ? out : [[]];
}


// ---------------------------------------------------------------------
// Catálogo de percursos (exemplos das capturas do Fabio, 20/12/2026,
// e planos clássicos conhecidos — estruturas geradas localmente,
// nenhuma tabela protegida copiada)
// ---------------------------------------------------------------------

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const AT_SEM_SAL_PRO = [...range(1, 18), ...range(21, 39)];
const AT_SEM_SAL = [...range(1, 18), ...range(20, 39)];
const NT_SEM_EV = range(44, 66);
const track = (label, books, repeats = 1) => ({ label, books, repeats });

export const READING_PLAN_PRESETS = Object.freeze([
  // Percursos diários das capturas
  { id: 'diario-4', group: 'diario', days: 365,
    label: 'Diário 4 — AT, NT, Salmos e Provérbios',
    desc: 'Quatro percursos ao mesmo tempo durante um ano: Antigo Testamento, Salmos, Provérbios e Novo Testamento, cada um uma vez.',
    tracks: [track('Antigo Testamento', AT_SEM_SAL_PRO), track('Salmos', [19]),
      track('Provérbios', [20]), track('Novo Testamento', range(40, 66))] },
  { id: 'diario-3', group: 'diario', days: 365,
    label: 'Diário 3 — AT, NT e Salmos',
    desc: 'Antigo Testamento, Salmos e Novo Testamento em paralelo durante um ano, cada um uma vez.',
    tracks: [track('Antigo Testamento', AT_SEM_SAL), track('Salmos', [19]),
      track('Novo Testamento', range(40, 66))] },
  { id: 'diario-at-nt', group: 'diario', days: 365,
    label: 'Diário AT e NT',
    desc: 'Um pouco do Antigo e um pouco do Novo Testamento todos os dias, durante um ano.',
    tracks: [track('Antigo Testamento', range(1, 39)),
      track('Novo Testamento', range(40, 66))] },
  { id: 'diario-5', group: 'diario', days: 365,
    label: 'Diário 5 — AT, NT, Evangelhos, Salmos e Provérbios',
    desc: 'Cinco percursos em paralelo: os Evangelhos ganham percurso próprio, além de AT, restante do NT, Salmos e Provérbios.',
    tracks: [track('Antigo Testamento', AT_SEM_SAL_PRO), track('Evangelhos', range(40, 43)),
      track('Salmos', [19]), track('Provérbios', [20]),
      track('Atos a Apocalipse', NT_SEM_EV)] },
  { id: 'diario-5-2', group: 'diario', days: 365,
    label: 'Diário 5.2 — repetições reforçadas',
    desc: 'AT uma vez; Evangelhos, Salmos e restante do NT duas vezes; Provérbios três vezes, em um ano.',
    tracks: [track('Antigo Testamento', AT_SEM_SAL_PRO), track('Evangelhos', range(40, 43), 2),
      track('Salmos', [19], 2), track('Provérbios', [20], 3),
      track('Atos a Apocalipse', NT_SEM_EV, 2)] },
  { id: 'diario-4-2', group: 'diario', days: 365,
    label: 'Diário 4.2 — NT, Salmos e Provérbios repetidos',
    desc: 'AT uma vez e NT, Salmos e Provérbios duas vezes, em quatro percursos durante um ano.',
    tracks: [track('Antigo Testamento', AT_SEM_SAL_PRO), track('Salmos', [19], 2),
      track('Provérbios', [20], 2), track('Novo Testamento', range(40, 66), 2)] },
  { id: 'diario-3-2', group: 'diario', days: 365,
    label: 'Diário 3.2 — Salmos e NT duas vezes',
    desc: 'AT uma vez, Salmos e Novo Testamento duas vezes, em três percursos durante um ano.',
    tracks: [track('Antigo Testamento', AT_SEM_SAL), track('Salmos', [19], 2),
      track('Novo Testamento', range(40, 66), 2)] },
  { id: 'diario-2-2', group: 'diario', days: 365,
    label: 'Diário 2.2 — AT uma vez, NT duas vezes',
    desc: 'Dois percursos: Antigo Testamento uma vez e Novo Testamento duas vezes em um ano.',
    tracks: [track('Antigo Testamento', range(1, 39)),
      track('Novo Testamento', range(40, 66), 2)] },
  { id: 'evangelhos-60', group: 'diario', days: 60,
    label: 'Evangelhos em 60 dias',
    desc: 'A história da vida de Jesus nos quatro Evangelhos, em 60 dias.',
    tracks: [track('Evangelhos', range(40, 43))] },
  { id: 'salmos-180', group: 'diario', days: 180,
    label: 'Salmos em 180 dias',
    desc: 'Os 150 Salmos em 180 dias, menos de um salmo por dia em média.',
    tracks: [track('Salmos', [19])] },
  { id: 'sabedoria-60', group: 'diario', days: 60,
    label: 'Sabedoria em 60 dias',
    desc: 'Salmos, Provérbios, Eclesiastes e Cantares em 60 dias.',
    tracks: [track('Salmos', [19]), track('Provérbios', [20]),
      track('Eclesiastes e Cantares', [21, 22])] },
  { id: 'nt-90', group: 'diario', days: 90,
    label: 'Novo Testamento em 90 dias',
    desc: 'O Novo Testamento inteiro em 90 dias, cerca de três capítulos por dia.',
    tracks: [track('Novo Testamento', range(40, 66))] },
  { id: 'biblia-90', group: 'diario', days: 90,
    label: 'Bíblia toda em 90 dias',
    desc: 'A Bíblia inteira em 90 dias, cerca de treze capítulos por dia.',
    tracks: [track('Bíblia', range(1, 66))] },
  { id: 'salmos-nt', group: 'diario', days: 365,
    label: 'Salmos e Novo Testamento em um ano',
    desc: 'Salmos duas vezes e Novo Testamento uma vez, em percursos paralelos.',
    tracks: [track('Salmos', [19], 2), track('Novo Testamento', range(40, 66))] },
  { id: 'nt-833', group: 'diario', days: 833,
    label: 'Novo Testamento em 833 dias',
    desc: 'Ritmo bem leve, como o plano de parágrafos das capturas: os 260 capítulos do NT espalhados por 833 dias (aqui por capítulos, não por parágrafos).',
    tracks: [track('Novo Testamento', range(40, 66))] },
  { id: 'at-5-anos', group: 'diario', days: 1825,
    label: 'Antigo Testamento em 5 anos',
    desc: 'Ritmo bem leve, como o plano das capturas: o AT inteiro em cinco anos, poucos versículos de cada vez em média de capítulos.',
    tracks: [track('Antigo Testamento', range(1, 39))] },
  // Clássicos e temáticos (estruturas públicas geradas aqui)
  { id: 'mcheyne', group: 'classicos', days: 365,
    label: "M'Cheyne — quatro leituras por dia",
    desc: "No espírito do calendário de Robert Murray M'Cheyne (1842): AT uma vez, Novo Testamento e Salmos duas vezes em um ano, gerado localmente sem copiar a tabela.",
    tracks: [track('Antigo Testamento', AT_SEM_SAL), track('Salmos', [19], 2),
      track('Novo Testamento', range(40, 66), 2)] },
  { id: 'horner', group: 'classicos', days: 365, mode: 'loop1',
    label: 'Professor Horner — dez listas',
    desc: 'Um capítulo de cada uma das dez listas por dia (Evangelhos, Lei, cartas, sabedoria, Salmos, Provérbios, história, profetas e Atos); lista que termina recomeça.',
    tracks: [track('Evangelhos', range(40, 43)), track('Lei', range(1, 5)),
      track('Cartas 1', [45, 46, 47, 48, 49, 50, 51, 58]),
      track('Cartas 2 e Apocalipse', [52, 53, 54, 55, 56, 57, 59, 60, 61, 62, 63, 64, 65, 66]),
      track('Sabedoria', [18, 21, 22]), track('Salmos', [19]),
      track('Provérbios', [20]), track('História do AT', range(6, 17)),
      track('Profetas', range(23, 39)), track('Atos', [44])] },
  { id: 'cinco-cinco', group: 'classicos', days: 260, mode: 'weekdays',
    label: '5x5x5 — NT um capítulo por dia útil',
    desc: 'Um capítulo do Novo Testamento por dia, cinco dias por semana (sem sábado e domingo), até completar os 260 capítulos.',
    tracks: [track('Novo Testamento', range(40, 66))] },
  { id: 'quatro-25', group: 'classicos', days: 300, mode: 'days25',
    label: 'Quatro leituras, 25 dias por mês',
    desc: 'Quatro percursos em paralelo lendo nos primeiros 25 dias de cada mês; os dias restantes do mês ficam livres, sem cobrança. Estrutura gerada aqui, sem tabela de terceiros.',
    tracks: [track('Lei e história inicial', range(1, 17)),
      track('Reinos, poesia e sabedoria', range(18, 22)),
      track('Profetas', range(23, 39)), track('Novo Testamento', range(40, 66))] },
  { id: 'generos-52', group: 'classicos', days: 364, mode: 'weekday-genres',
    label: '52 semanas — um gênero por dia da semana',
    desc: 'Cada dia da semana tem seu gênero: domingo cartas, segunda Lei, terça história, quarta Salmos, quinta poesia, sexta profecia e sábado Evangelhos e Atos. Bíblia inteira em 52 semanas.',
    tracks: [track('Cartas', range(45, 65)), track('Lei', range(1, 5)),
      track('História', range(6, 17)), track('Salmos', [19]),
      track('Poesia e sabedoria', [18, 20, 21, 22]),
      track('Profecia', [...range(23, 39), 66]),
      track('Evangelhos e Atos', range(40, 44))] },
  { id: 'livro-por-vez', group: 'classicos', days: 365,
    label: 'Livro por vez — AT e NT juntos',
    desc: 'Duas leituras por dia, uma do AT e uma do NT, terminando um livro antes de passar ao próximo em cada Testamento.',
    tracks: [track('Antigo Testamento', range(1, 39)),
      track('Novo Testamento', range(40, 66))] },
  { id: 'pentateuco-90', group: 'classicos', days: 90,
    label: 'Pentateuco em 90 dias',
    desc: 'Gênesis a Deuteronômio em 90 dias, cerca de dois capítulos por dia.',
    tracks: [track('Pentateuco', range(1, 5))] },
  { id: 'profetas-180', group: 'classicos', days: 180,
    label: 'Profetas em 180 dias',
    desc: 'Isaías a Malaquias em 180 dias, com o restante da história como pano de fundo quando quiser.',
    tracks: [track('Profetas', range(23, 39))] },
  { id: 'cartas-paulo-60', group: 'classicos', days: 60,
    label: 'Cartas de Paulo em 60 dias',
    desc: 'Romanos a Filemom em 60 dias, uma carta de cada vez.',
    tracks: [track('Cartas de Paulo', range(45, 57))] },
  { id: 'evangelhos-atos-90', group: 'classicos', days: 90,
    label: 'Evangelhos e Atos em 90 dias',
    desc: 'Mateus a Atos em 90 dias: vida de Jesus e nascimento da igreja.',
    tracks: [track('Evangelhos e Atos', range(40, 44))] },
  { id: 'historia-at-180', group: 'classicos', days: 180,
    label: 'História do AT em 180 dias',
    desc: 'Josué a Ester em 180 dias, a narrativa de Israel depois da Lei.',
    tracks: [track('História do AT', range(6, 17))] }
]);

export function presetsForGroup(group) {
  return READING_PLAN_PRESETS.filter((preset) => preset.group === group);
}

function repeatChapters(chapters, repeats) {
  const times = Math.max(1, Math.min(5, Math.floor(Number(repeats) || 1)));
  const out = [];
  for (let i = 0; i < times; i += 1) out.push(...chapters);
  return out;
}

/**
 * Espalha uma sequência por `days` dias de forma proporcional:
 * percurso curto tem dias sem leitura dele; percurso longo tem
 * dois ou três capítulos no mesmo dia. Devolve array de `days`
 * listas (algumas podem vir vazias para este percurso).
 */
export function spreadChapters(chapters, days) {
  const totalDays = Math.max(1, Math.floor(Number(days) || 1));
  const out = Array.from({ length: totalDays }, () => []);
  const list = Array.isArray(chapters) ? chapters : [];
  list.forEach((item, i) => {
    const day = Math.min(totalDays - 1,
      Math.floor((i * totalDays) / Math.max(1, list.length)));
    out[day].push(item);
  });
  return out;
}

function trackChapters(trackDef) {
  return repeatChapters(chaptersForBooks(trackDef.books), trackDef.repeats);
}

/** Dias de um plano de percursos simultâneos. */
export function buildTrackDays(tracks, days, mode = '', startDate = '') {
  const totalDays = Math.max(1, Math.floor(Number(days) || 365));
  if (mode === 'loop1') {
    const lists = tracks.map((t) => chaptersForBooks(t.books)
      .map((item) => ({ ...item, track: t.label })));
    return Array.from({ length: totalDays }, (_, d) => (
      lists.map((list) => list[d % list.length]).filter(Boolean)
    ));
  }
  if (mode === 'weekday-genres') {
    // tracks[0]=domingo ... tracks[6]=sábado; cada gênero lê só no
    // seu dia da semana, 52 vezes ao longo de 364 dias.
    const perTrack = tracks.map((t) => spreadChapters(trackChapters(t)
      .map((item) => ({ ...item, track: t.label })), 52));
    const counters = tracks.map(() => 0);
    const [y, m, d0] = String(startDate || toIsoDate()).split('-').map(Number);
    return Array.from({ length: totalDays }, (_, d) => {
      const date = new Date(y, m - 1, d0 + d);
      const wd = date.getDay();
      const items = perTrack[wd][counters[wd]] || [];
      counters[wd] += 1;
      return items;
    });
  }
  if (tracks.length === 1) {
    const chapters = trackChapters(tracks[0])
      .map((item) => ({ ...item, track: tracks[0].label }));
    if (chapters.length >= totalDays) {
      return distributeChapters(chapters, totalDays);
    }
  }
  const perTrack = tracks.map((t) => spreadChapters(trackChapters(t)
    .map((item) => ({ ...item, track: t.label })), totalDays));
  const merged = Array.from({ length: totalDays }, (_, d) => (
    perTrack.flatMap((daysOfTrack) => daysOfTrack[d] || [])
  ));
  // Dia sem nenhuma leitura não existe no plano: empresta um capítulo
  // do dia anterior mais cheio (quando há capítulos suficientes).
  for (let d = 0; d < merged.length; d += 1) {
    if (merged[d].length) continue;
    for (let back = d - 1; back >= 0; back -= 1) {
      if (merged[back].length > 1) {
        merged[d].push(merged[back].pop());
        break;
      }
    }
  }
  return merged;
}

/** Datas de leitura conforme o ritmo (dias úteis / 25 por mês). */
export function readingDates(mode, count, startDate) {
  const dates = [];
  let cursor = startDate;
  let guard = 0;
  while (dates.length < count && guard < count * 4 + 400) {
    guard += 1;
    const [y, m, d] = cursor.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    const wd = date.getDay();
    const include = mode === 'weekdays' ? (wd >= 1 && wd <= 5)
      : mode === 'days25' ? d <= 25
        : true;
    if (include) dates.push(cursor);
    cursor = addDaysIso(cursor, 1);
  }
  return dates;
}

// ---------------------------------------------------------------------
// Persistência
// ---------------------------------------------------------------------

function sanitizePlan(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.days)) return null;
  const days = raw.days.map((day, idx) => ({
    n: idx + 1,
    date: isValidIso(day && day.date) ? day.date : '',
    items: (Array.isArray(day && day.items) ? day.items : [])
      .filter((it) => it && Number(it.book) >= 1 && Number(it.book) <= 66
        && Number(it.chapter) >= 1)
      .map((it) => ({
        book: Number(it.book),
        chapter: Number(it.chapter),
        done: Boolean(it.done),
        ...(it.track ? { track: String(it.track) } : {}),
        ...(it.extra ? { extra: true } : {})
      }))
  })).filter((day) => day.items.length);
  if (!days.length) return null;
  return {
    id: String(raw.id || `plano-${idxFallbackId()}`),
    title: String(raw.title || 'Plano de leitura'),
    kind: PLAN_KINDS.some((k) => k.id === raw.kind) ? raw.kind : 'canonico',
    note: String(raw.note || ''),
    createdAt: Number(raw.createdAt) || Date.now(),
    startDate: isValidIso(raw.startDate) ? raw.startDate : (days[0].date || toIsoDate()),
    totalDays: days.length,
    days
  };
}

let fallbackSeq = 0;
function idxFallbackId() {
  fallbackSeq += 1;
  return `${Date.now()}-${fallbackSeq}`;
}

/**
 * Lê os planos salvos. Erro de leitura ≠ vazio: devolve
 * { plans, activeId, error } com error preenchido quando o conteúdo
 * salvo está ilegível (a tela mostra o erro, não apaga nada sozinha).
 */
export function loadReadingPlans() {
  let raw = null;
  try {
    raw = window.localStorage.getItem(READING_PLANS_KEY);
  } catch (err) {
    return {
      plans: [], activeId: '', markInBible: true,
      error: String((err && err.message) || err)
    };
  }
  if (!raw) return { plans: [], activeId: '', markInBible: true, error: '' };
  try {
    const parsed = JSON.parse(raw);
    const plans = (Array.isArray(parsed && parsed.plans) ? parsed.plans : [])
      .map(sanitizePlan).filter(Boolean);
    const activeId = plans.some((p) => p.id === (parsed && parsed.activeId))
      ? String(parsed.activeId)
      : (plans[0] ? plans[0].id : '');
    return {
      plans, activeId,
      // Marcação dos textos do plano na Bíblia (Fabio, 02/01/2027):
      // ligada por padrão; só desliga se ele desligar na tela do plano.
      markInBible: !(parsed && parsed.markInBible === false),
      error: ''
    };
  } catch (err) {
    return {
      plans: [], activeId: '', markInBible: true,
      error: `Os planos salvos não puderam ser lidos (${String((err && err.message) || err)}). Nada foi apagado.`
    };
  }
}

export function saveReadingPlans(plans, activeId, markInBible) {
  try {
    // Quem salva sem dizer a preferência não apaga a escolha guardada.
    let mark = markInBible;
    if (typeof mark !== 'boolean') {
      try {
        const prev = JSON.parse(
          window.localStorage.getItem(READING_PLANS_KEY) || 'null');
        mark = !(prev && prev.markInBible === false);
      } catch (err) { mark = true; }
    }
    window.localStorage.setItem(READING_PLANS_KEY, JSON.stringify({
      plans: Array.isArray(plans) ? plans : [],
      activeId: String(activeId || ''),
      markInBible: mark
    }));
    return true;
  } catch (err) {
    return false;
  }
}

// ---------------------------------------------------------------------
// Marcação na Bíblia dos textos que faltam ler (Fabio, 02/01/2027)
// Ligada à referência (livro/capítulo), nunca à versão: aparece em
// qualquer Bíblia instalada. Marcam-se os capítulos ainda não lidos
// com data até hoje; se nenhum estiver vencido, os do próximo dia
// com leitura. Ao marcar como lido, a marcação desativa sozinha.
// ---------------------------------------------------------------------

export function dueReadingPlanEntries(plans, todayIso = toIsoDate()) {
  const entries = [];
  for (const plan of Array.isArray(plans) ? plans : []) {
    const days = plan && Array.isArray(plan.days) ? plan.days : [];
    const collect = (day) => {
      day.items.forEach((item, idx) => {
        if (item.done) return;
        entries.push({
          planId: plan.id, planTitle: plan.title,
          dayN: day.n, date: day.date, idx,
          book: item.book, chapter: item.chapter
        });
      });
    };
    const dueDays = days.filter((d) => d.date && d.date <= todayIso
      && d.items.some((it) => !it.done));
    if (dueDays.length) {
      dueDays.forEach(collect);
    } else {
      const next = days.find((d) => d.items.some((it) => !it.done));
      if (next) collect(next);
    }
  }
  return entries;
}

/** Ocorrências devidas de um capítulo, em todos os planos. */
export function readingPlanEntriesForChapter(plans, book, chapter,
  todayIso = toIsoDate()) {
  return dueReadingPlanEntries(plans, todayIso)
    .filter((e) => e.book === Number(book) && e.chapter === Number(chapter));
}

/**
 * Marca/desmarca ocorrências exatas (plano + dia + posição), sem
 * tocar em repetição futura do mesmo capítulo. Devolve planos novos.
 */
export function setReadingPlanEntriesDone(plans, entries, done) {
  const wanted = new Set((Array.isArray(entries) ? entries : [])
    .map((e) => `${e.planId}|${e.dayN}|${e.idx}`));
  if (!wanted.size) return Array.isArray(plans) ? plans : [];
  return (Array.isArray(plans) ? plans : []).map((plan) => ({
    ...plan,
    days: plan.days.map((day) => ({
      ...day,
      items: day.items.map((item, idx) => (
        wanted.has(`${plan.id}|${day.n}|${idx}`)
          ? { ...item, done: Boolean(done) }
          : item
      ))
    }))
  }));
}

// ---------------------------------------------------------------------
// Criação e progresso
// ---------------------------------------------------------------------

function defaultTitle(kind, params) {
  if (params.presetLabel) return params.presetLabel;
  if (kind === 'personalizado') return `Meu ritmo em ${params.days} dias`;
  if (kind === 'importado') return 'Plano importado';
  let customDates = null;
  if (kind === 'diario' || kind === 'classicos') {
    const preset = READING_PLAN_PRESETS.find((p) => p.id === params.preset
      && p.group === kind) || presetsForGroup(kind)[0];
    const fixed = ['weekdays', 'days25', 'weekday-genres'].includes(preset.mode);
    requestedDays = fixed ? preset.days
      : Math.max(7, Math.min(3650,
        Math.floor(Number(params.days) || preset.days)));
    dayChunks = buildTrackDays(preset.tracks, requestedDays,
      preset.mode || '', startDate);
    chapters = dayChunks.flat();
    if (preset.mode === 'weekdays' || preset.mode === 'days25') {
      customDates = readingDates(preset.mode, dayChunks.length, startDate);
    } else if (dayChunks.some((items) => !items.length)) {
      // Menos capítulos que dias (ex.: AT em 5 anos): ficam só os dias
      // com leitura, espalhados pelo período inteiro.
      const kept = dayChunks.filter((items) => items.length);
      customDates = kept.map((_, idx) => addDaysIso(startDate,
        Math.floor((idx * requestedDays) / kept.length)));
      dayChunks = kept;
      chapters = dayChunks.flat();
    }
    note = `${preset.desc} Percursos: ${preset.tracks
      .map((t) => `${t.label}${t.repeats > 1 ? ` (${t.repeats} vezes)` : ''}`)
      .join(' · ')}.`;
    if (!params.title) params = { ...params, presetLabel: preset.label };
  } else if (kind === 'personalizado') {
    requestedDays = Math.max(7, Math.min(3650,
      Math.floor(Number(params.days) || 365)));
    const defs = [
      ['Antigo Testamento', AT_SEM_SAL_PRO, params.repeatAt],
      ['Evangelhos', range(40, 43), params.repeatGospels],
      ['Salmos', [19], params.repeatPsalms],
      ['Provérbios', [20], params.repeatProverbs],
      ['Atos a Apocalipse', NT_SEM_EV, params.repeatNt]
    ].filter(([, , repeats]) => Number(repeats) > 0)
      .map(([label, books, repeats]) => track(label, books, Number(repeats)));
    if (!defs.length) {
      throw new Error('Escolha pelo menos um percurso com repetição maior que zero.');
    }
    dayChunks = buildTrackDays(defs, requestedDays);
    if (dayChunks.some((items) => !items.length)) {
      const kept = dayChunks.filter((items) => items.length);
      customDates = kept.map((_, idx) => addDaysIso(startDate,
        Math.floor((idx * requestedDays) / kept.length)));
      dayChunks = kept;
    }
    chapters = dayChunks.flat();
    note = `Percursos no seu ritmo: ${defs
      .map((t) => `${t.label} (${t.repeats} ${t.repeats === 1 ? 'vez' : 'vezes'})`)
      .join(' · ')} em ${requestedDays} dias.`;
  } else if (kind === 'importado') {
    const parsed = parseImportedPlanText(params.importText || '');
    if (!parsed.days.length) {
      throw new Error('Não achei referências de capítulos no texto colado. '
        + 'Use uma linha por dia, por exemplo: Dia 1: Gênesis 1-3; Salmos 1');
    }
    dayChunks = parsed.days;
    chapters = dayChunks.flat();
    requestedDays = dayChunks.length;
    note = `Plano importado do texto colado: ${parsed.days.length} `
      + `${parsed.days.length === 1 ? 'dia' : 'dias'} com referências`
      + `${parsed.ignoredLines ? `; ${parsed.ignoredLines} ${parsed.ignoredLines === 1 ? 'linha sem referência foi ignorada' : 'linhas sem referência foram ignoradas'}` : ''}.`;
  } else if (kind === 'canonico') {
    const scopeLabel = params.scope === 'at' ? 'Antigo Testamento'
      : params.scope === 'nt' ? 'Novo Testamento' : 'Bíblia inteira';
    return `${scopeLabel} em ${params.days} dias`;
  }
  if (kind === 'cronologico') return `Cronológico em ${params.days} dias`;
  if (kind === 'sabedoria') return `Sabedoria & Salmos em ${params.days} dias`;
  const names = (params.books || []).map((id) => getBookName(id)).filter(Boolean);
  const shown = names.length > 3
    ? `${names.slice(0, 3).join(', ')} e mais ${names.length - 3}`
    : names.join(', ');
  return `${shown || 'Livros escolhidos'} — ${params.chaptersPerDay} ${Number(params.chaptersPerDay)===1?'capítulo':'capítulos'} por dia`;
}

/**
 * Cria um plano a partir dos parâmetros do formulário.
 * params: { kind, scope, days, books, chaptersPerDay, startDate, title }
 * Devolve o plano (ainda não salvo — quem chama salva a lista).
 */
export async function buildReadingPlan(params = {}) {
  const kind = PLAN_KINDS.some((k) => k.id === params.kind)
    ? params.kind : 'canonico';
  const startDate = isValidIso(params.startDate) ? params.startDate : toIsoDate();
  let chapters = [];
  let dayChunks = [];
  let note = '';
  let requestedDays = 0;

  let customDates = null;
  if (kind === 'diario' || kind === 'classicos') {
    const preset = READING_PLAN_PRESETS.find((p) => p.id === params.preset
      && p.group === kind) || presetsForGroup(kind)[0];
    const fixed = ['weekdays', 'days25', 'weekday-genres'].includes(preset.mode);
    requestedDays = fixed ? preset.days
      : Math.max(7, Math.min(3650,
        Math.floor(Number(params.days) || preset.days)));
    dayChunks = buildTrackDays(preset.tracks, requestedDays,
      preset.mode || '', startDate);
    chapters = dayChunks.flat();
    if (preset.mode === 'weekdays' || preset.mode === 'days25') {
      customDates = readingDates(preset.mode, dayChunks.length, startDate);
    } else if (dayChunks.some((items) => !items.length)) {
      // Menos capítulos que dias (ex.: AT em 5 anos): ficam só os dias
      // com leitura, espalhados pelo período inteiro.
      const kept = dayChunks.filter((items) => items.length);
      customDates = kept.map((_, idx) => addDaysIso(startDate,
        Math.floor((idx * requestedDays) / kept.length)));
      dayChunks = kept;
      chapters = dayChunks.flat();
    }
    note = `${preset.desc} Percursos: ${preset.tracks
      .map((t) => `${t.label}${t.repeats > 1 ? ` (${t.repeats} vezes)` : ''}`)
      .join(' · ')}.`;
    if (!params.title) params = { ...params, presetLabel: preset.label };
  } else if (kind === 'personalizado') {
    requestedDays = Math.max(7, Math.min(3650,
      Math.floor(Number(params.days) || 365)));
    const defs = [
      ['Antigo Testamento', AT_SEM_SAL_PRO, params.repeatAt],
      ['Evangelhos', range(40, 43), params.repeatGospels],
      ['Salmos', [19], params.repeatPsalms],
      ['Provérbios', [20], params.repeatProverbs],
      ['Atos a Apocalipse', NT_SEM_EV, params.repeatNt]
    ].filter(([, , repeats]) => Number(repeats) > 0)
      .map(([label, books, repeats]) => track(label, books, Number(repeats)));
    if (!defs.length) {
      throw new Error('Escolha pelo menos um percurso com repetição maior que zero.');
    }
    dayChunks = buildTrackDays(defs, requestedDays);
    if (dayChunks.some((items) => !items.length)) {
      const kept = dayChunks.filter((items) => items.length);
      customDates = kept.map((_, idx) => addDaysIso(startDate,
        Math.floor((idx * requestedDays) / kept.length)));
      dayChunks = kept;
    }
    chapters = dayChunks.flat();
    note = `Percursos no seu ritmo: ${defs
      .map((t) => `${t.label} (${t.repeats} ${t.repeats === 1 ? 'vez' : 'vezes'})`)
      .join(' · ')} em ${requestedDays} dias.`;
  } else if (kind === 'importado') {
    const parsed = parseImportedPlanText(params.importText || '');
    if (!parsed.days.length) {
      throw new Error('Não achei referências de capítulos no texto colado. '
        + 'Use uma linha por dia, por exemplo: Dia 1: Gênesis 1-3; Salmos 1');
    }
    dayChunks = parsed.days;
    chapters = dayChunks.flat();
    requestedDays = dayChunks.length;
    note = `Plano importado do texto colado: ${parsed.days.length} `
      + `${parsed.days.length === 1 ? 'dia' : 'dias'} com referências`
      + `${parsed.ignoredLines ? `; ${parsed.ignoredLines} ${parsed.ignoredLines === 1 ? 'linha sem referência foi ignorada' : 'linhas sem referência foram ignoradas'}` : ''}.`;
  } else if (kind === 'canonico') {
    requestedDays = [30, 90, 180, 365].includes(Number(params.days))
      ? Number(params.days) : 90;
    chapters = canonicalChapters(params.scope || 'all');
    dayChunks = distributeChapters(chapters, requestedDays);
  } else if (kind === 'sabedoria') {
    requestedDays = [30, 60].includes(Number(params.days))
      ? Number(params.days) : 30;
    chapters = wisdomChapters();
    dayChunks = distributeChapters(chapters, requestedDays);
    note = 'Salmos e Provérbios entrelaçados: cada dia mistura os dois livros.';
  } else if (kind === 'por-livro') {
    const books = (Array.isArray(params.books) ? params.books : [])
      .map(Number).filter((id) => id >= 1 && id <= 66);
    if (!books.length) {
      throw new Error('Escolha pelo menos um livro para o plano Por Livro / Estudo.');
    }
    chapters = chaptersForBooks(books);
    dayChunks = chunkChapters(chapters, params.chaptersPerDay);
  } else {
    requestedDays = [30, 90, 180, 365].includes(Number(params.days))
      ? Number(params.days) : 365;
    const result = await chronologicalChapters();
    chapters = result.chapters;
    dayChunks = distributeChapters(chapters, requestedDays);
    if (result.eventsAvailable) {
      const info = getEventsDatasetInfo();
      note = `Ordem pelo ano do evento mais antigo de cada capítulo `
        + `(${result.chaptersWithEvent} de ${chapters.length} capítulos têm evento; `
        + `os demais entram entre os vizinhos canônicos). `
        + `Fonte: ${info.attribution || 'EventosTheographic'}. `
        + 'Datas absolutas são modelo cronológico, não certeza.';
    } else {
      note = 'O módulo EventosTheographic não está instalado neste aparelho, '
        + 'então este plano foi gerado na ordem canônica (não é cronológico). '
        + 'Instale o módulo e crie o plano de novo para a ordem pelos eventos.';
    }
  }

  if (requestedDays && dayChunks.length < requestedDays && !customDates) {
    note = `${note ? `${note} ` : ''}São ${chapters.length} capítulos, menos que `
      + `${requestedDays} dias: o plano ficou com ${dayChunks.length} dias `
      + '(1 capítulo por dia), sem dias vazios.';
  }

  const title = String(params.title || '').trim()
    || defaultTitle(kind, { ...params, days: requestedDays || dayChunks.length });
  return {
    id: `plano-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    title,
    kind,
    note,
    createdAt: Date.now(),
    startDate,
    totalDays: dayChunks.length,
    days: dayChunks.map((items, idx) => ({
      n: idx + 1,
      date: (customDates && customDates[idx]) || addDaysIso(startDate, idx),
      items: items.map((it) => ({
        book: it.book, chapter: it.chapter, done: false,
        ...(it.track ? { track: it.track } : {})
      }))
    }))
  };
}

export function planProgress(plan) {
  const days = plan && Array.isArray(plan.days) ? plan.days : [];
  const totalDays = days.length;
  const doneDays = days.filter(
    (d) => d.items.length && d.items.every((it) => it.done)
  ).length;
  const totalChapters = days.reduce((sum, d) => sum + d.items.length, 0);
  const doneChapters = days.reduce(
    (sum, d) => sum + d.items.filter((it) => it.done).length, 0
  );
  return {
    totalDays,
    doneDays,
    totalChapters,
    doneChapters,
    percent: totalDays ? Math.round((doneDays / totalDays) * 100) : 0,
    finished: totalDays > 0 && doneDays === totalDays
  };
}

/**
 * Dia a mostrar no cartão principal: o dia de hoje; se hoje está
 * antes do início, o primeiro dia; se o dia de hoje já foi lido ou
 * a data passou, o próximo dia ainda não lido (sem rótulo de atraso).
 * Devolve { day, relation: 'hoje'|'inicio'|'proximo'|'concluido' }.
 */
export function currentPlanDay(plan, todayIso = toIsoDate()) {
  const days = plan && Array.isArray(plan.days) ? plan.days : [];
  if (!days.length) return { day: null, relation: 'concluido' };
  const today = days.find((d) => d.date === todayIso);
  const firstUndone = days.find(
    (d) => d.items.some((it) => !it.done)
  );
  if (!firstUndone) return { day: days[days.length - 1], relation: 'concluido' };
  if (today && today.items.some((it) => !it.done)) {
    return { day: today, relation: 'hoje' };
  }
  if (todayIso < days[0].date) return { day: firstUndone, relation: 'inicio' };
  return { day: firstUndone, relation: 'proximo' };
}

/**
 * Recalcular a partir de hoje, sem culpa: dias totalmente lidos
 * ficam como histórico (com suas datas); os capítulos restantes são
 * redistribuídos equilibrados pelos dias que faltam, começando hoje.
 * O total de dias do plano não muda. Devolve um plano novo.
 */
export function recalculatePlanFromToday(plan, todayIso = toIsoDate()) {
  if (!plan || !Array.isArray(plan.days)) return plan;
  const doneDays = plan.days.filter(
    (d) => d.items.length && d.items.every((it) => it.done)
  );
  const remaining = [];
  for (const day of plan.days) {
    for (const item of day.items) {
      if (!item.done) remaining.push({ ...item, done: false });
    }
  }
  if (!remaining.length) return plan;
  const remainingDayCount = Math.max(1, plan.days.length - doneDays.length);
  const chunks = distributeChapters(remaining, remainingDayCount);
  const days = [
    ...doneDays.map((d) => ({
      date: d.date,
      items: d.items.map((it) => ({ ...it, done: true }))
    })),
    ...chunks.map((items, idx) => ({
      date: addDaysIso(todayIso, idx),
      items: items.map((it) => ({ ...it, done: false }))
    }))
  ].map((d, idx) => ({ ...d, n: idx + 1 }));
  return { ...plan, totalDays: days.length, days };
}

// ---------------------------------------------------------------------
// Importação de plano por texto (área de transferência)
// Uma linha por dia; referências em português ou inglês, por exemplo
// "Jan 1 Gen 1-3", "Dia 1: Gênesis 1-3; Salmos 1", "1/1 Gn 1, Sl 1".
// ---------------------------------------------------------------------

const BOOK_ALIASES = (() => {
  const map = new Map();
  const norm = (t) => String(t).toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
  for (const book of BOOKS_66) {
    map.set(norm(book.name), book.id);
    map.set(norm(book.abbr), book.id);
  }
  const extra = {
    gen: 1, genesis: 1, exo: 2, exodus: 2, exodo: 2, lev: 3, leviticus: 3,
    num: 4, numbers: 4, numeros: 4, deu: 5, deut: 5, deuteronomy: 5,
    jos: 6, joshua: 6, josue: 6, jdg: 7, judges: 7, juizes: 7, rut: 8, ruth: 8,
    '1sa': 9, '1sam': 9, '1samuel': 9, '2sa': 10, '2sam': 10, '2samuel': 10,
    '1ki': 11, '1kings': 11, '1reis': 11, '2ki': 12, '2kings': 12, '2reis': 12,
    '1ch': 13, '1chronicles': 13, '1cronicas': 13, '2ch': 14,
    '2chronicles': 14, '2cronicas': 14, ezr: 15, ezra: 15, esdras: 15,
    neh: 16, nehemiah: 16, neemias: 16, est: 17, esther: 17, ester: 17,
    job: 18, jo: 18, psa: 19, ps: 19, psalms: 19, salmos: 19, salmo: 19,
    pro: 20, prov: 20, proverbs: 20, proverbios: 20, ecc: 21,
    ecclesiastes: 21, eclesiastes: 21, son: 22, song: 22, cantares: 22,
    isa: 23, isaiah: 23, isaias: 23, jer: 24, jeremiah: 24, jeremias: 24,
    lam: 25, lamentations: 25, lamentacoes: 25, eze: 26, ezekiel: 26,
    ezequiel: 26, dan: 27, daniel: 27, hos: 28, hosea: 28, oseias: 28,
    joe: 29, joel: 29, amo: 30, amos: 30, oba: 31, obadiah: 31, obadias: 31,
    jon: 32, jonah: 32, jonas: 32, mic: 33, micah: 33, miqueias: 33,
    nah: 34, nahum: 34, naum: 34, hab: 35, habakkuk: 35, habacuque: 35,
    zep: 36, zephaniah: 36, sofonias: 36, hag: 37, haggai: 37, ageu: 37,
    zec: 38, zechariah: 38, zacarias: 38, mal: 39, malachi: 39, malaquias: 39,
    mat: 40, matthew: 40, mateus: 40, mar: 41, mark: 41, marcos: 41,
    luk: 42, luke: 42, lucas: 42, joh: 43, john: 43, joao: 43, act: 44,
    acts: 44, atos: 44, rom: 45, romans: 45, romanos: 45, '1co': 46,
    '1corinthians': 46, '1corintios': 46, '2co': 47, '2corinthians': 47,
    '2corintios': 47, gal: 48, galatians: 48, galatas: 48, eph: 49,
    ephesians: 49, efesios: 49, php: 50, philippians: 50, filipenses: 50,
    col: 51, colossians: 51, colossenses: 51, '1th': 52,
    '1thessalonians': 52, '1tessalonicenses': 52, '2th': 53,
    '2thessalonians': 53, '2tessalonicenses': 53, '1ti': 54,
    '1timothy': 54, '1timoteo': 54, '2ti': 55, '2timothy': 55,
    '2timoteo': 55, tit: 56, titus: 56, tito: 56, phm: 57, philemon: 57,
    filemom: 57, heb: 58, hebrews: 58, hebreus: 58, jas: 59, james: 59,
    tiago: 59, '1pe': 60, '1peter': 60, '1pedro': 60, '2pe': 61,
    '2peter': 61, '2pedro': 61, '1jo': 62, '1john': 62, '1joao': 62,
    '2jo': 63, '2john': 63, '2joao': 63, '3jo': 64, '3john': 64,
    '3joao': 64, jud: 65, jude: 65, judas: 65, rev: 66, revelation: 66,
    apocalipse: 66
  };
  for (const [alias, id] of Object.entries(extra)) map.set(alias, id);
  return map;
})();

export function parseImportedPlanText(text) {
  const norm = (t) => String(t).toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '');
  const days = [];
  let ignoredLines = 0;
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = norm(rawLine).trim();
    if (!line) continue;
    const items = [];
    // livro + capítulo[-capítulo] (versículo após ':' é ignorado)
    const re = /(?:^|[\s;,+])((?:[123]\s*)?[a-z]{2,})\s+(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?(?::\d{1,3}(?:\s*[-–]\s*\d{1,3})?)?/g;
    let match;
    while ((match = re.exec(line)) !== null) {
      const alias = match[1].replace(/\s+/g, '');
      const bookId = BOOK_ALIASES.get(alias);
      if (!bookId) continue;
      const book = BOOKS_66.find((b) => b.id === bookId);
      const from = Math.max(1, Number(match[2]));
      const to = Math.min(book.chapters,
        Math.max(from, Number(match[3] || match[2])));
      if (from > book.chapters) continue;
      for (let c = from; c <= to; c += 1) items.push({ book: bookId, chapter: c });
    }
    if (items.length) days.push(items);
    else ignoredLines += 1;
  }
  return { days, ignoredLines };
}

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
  { id: 'cronologico', label: 'Cronológico' },
  { id: 'por-livro', label: 'Por Livro / Estudo' },
  { id: 'sabedoria', label: 'Sabedoria & Salmos' }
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
        done: Boolean(it.done)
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
    return { plans: [], activeId: '', error: String((err && err.message) || err) };
  }
  if (!raw) return { plans: [], activeId: '', error: '' };
  try {
    const parsed = JSON.parse(raw);
    const plans = (Array.isArray(parsed && parsed.plans) ? parsed.plans : [])
      .map(sanitizePlan).filter(Boolean);
    const activeId = plans.some((p) => p.id === (parsed && parsed.activeId))
      ? String(parsed.activeId)
      : (plans[0] ? plans[0].id : '');
    return { plans, activeId, error: '' };
  } catch (err) {
    return {
      plans: [], activeId: '',
      error: `Os planos salvos não puderam ser lidos (${String((err && err.message) || err)}). Nada foi apagado.`
    };
  }
}

export function saveReadingPlans(plans, activeId) {
  try {
    window.localStorage.setItem(READING_PLANS_KEY, JSON.stringify({
      plans: Array.isArray(plans) ? plans : [],
      activeId: String(activeId || '')
    }));
    return true;
  } catch (err) {
    return false;
  }
}

// ---------------------------------------------------------------------
// Criação e progresso
// ---------------------------------------------------------------------

function defaultTitle(kind, params) {
  if (kind === 'canonico') {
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

  if (kind === 'canonico') {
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

  if (requestedDays && dayChunks.length < requestedDays) {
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
      date: addDaysIso(startDate, idx),
      items: items.map((it) => ({ book: it.book, chapter: it.chapter, done: false }))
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
      if (!item.done) remaining.push({ book: item.book, chapter: item.chapter });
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

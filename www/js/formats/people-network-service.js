/**
 * Rede de Pessoas (Item 32 do plano das 24 ferramentas, 19/12/2026).
 *
 * Grafo sobre PessoasTheographic + EventosTheographic (módulos
 * instalados): laços familiares explícitos, co-participação em
 * eventos (participante resolvido só quando o nome é único na base —
 * homônimo nunca é chutado) e co-menção no mesmo versículo. Visão de
 * 1 pessoa (vizinhança, eventos, lugares), caminho mais curto (BFS)
 * entre 2 pessoas com os versículos de cada elo, alternativa de
 * 2 elos mais forte quando o caminho direto existe, e desambiguação
 * de homônimos com critérios e grau de certeza declarado.
 *
 * Selos: relação explícita/co-menção = Fato; mudança de
 * relacionamento = Inferência; datas aproximadas e identificação de
 * homônimos = Modelo. Nome de exibição é o da base traduzida
 * (ex.: "João Marcos", também chamado Marcos).
 */
import { loadEbAppJson, ebappMissingMessage } from './ebapp.js';
import { formatReference } from '../core/canon.js';

let cachePromise = null;
let cache = null;

export function normalizePeopleName(text) {
  return String(text || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

function personFromTuple(tuple, index, places) {
  const verses = (Array.isArray(tuple[12]) ? tuple[12] : [])
    .filter((v) => Array.isArray(v) && v.length >= 3)
    .map((v) => [Number(v[0]), Number(v[1]), Number(v[2])])
    .filter((v) => v[0] > 0 && v[1] > 0 && v[2] > 0);
  const ids = (list) => (Array.isArray(list) ? list : [])
    .map((i) => Number(i) + 1).filter((id) => id > 0);
  const place = (idx) => {
    const p = places[Number(idx)];
    return p ? { name: String(p[0] || ''), lat: Number(p[1]), lon: Number(p[2]) } : null;
  };
  return {
    id: index + 1,
    name: String(tuple[0] || '').trim(),
    displayTitle: String(tuple[10] || '').trim(),
    alsoCalled: String(tuple[11] || '').trim(),
    surname: String(tuple[14] || '').trim(),
    gender: String(tuple[1] || '').trim(),
    birthYear: tuple[2] === null || tuple[2] === undefined ? null : Number(tuple[2]),
    deathYear: tuple[3] === null || tuple[3] === undefined ? null : Number(tuple[3]),
    fatherIds: ids(tuple[4]), motherIds: ids(tuple[5]),
    spouseIds: ids(tuple[6]), childIds: ids(tuple[7]), siblingIds: ids(tuple[8]),
    verseCount: Number(tuple[9]) || verses.length,
    verses,
    birthPlace: place(tuple[16]), deathPlace: place(tuple[17])
  };
}

export function personLabel(person) {
  if (!person) return '';
  if (person.displayTitle && person.displayTitle !== person.name) return person.displayTitle;
  return person.name;
}

async function loadNetwork() {
  if (cache) return cache;
  if (cachePromise) return cachePromise;
  cachePromise = (async () => {
    let peoplePayload;
    try {
      peoplePayload = await loadEbAppJson('pessoas', 'dados');
    } catch (err) {
      throw new Error(ebappMissingMessage('pessoas'));
    }
    const places = Array.isArray(peoplePayload.places) ? peoplePayload.places : [];
    const people = (Array.isArray(peoplePayload.people) ? peoplePayload.people : [])
      .map((tuple, i) => (Array.isArray(tuple) && tuple.length
        ? personFromTuple(tuple, i, places) : null));
    const byId = new Map(people.filter(Boolean).map((p) => [p.id, p]));

    // Índice nome -> pessoas (para busca, homônimos e participantes).
    const byNormName = new Map();
    people.forEach((p) => {
      if (!p) return;
      [p.name, p.displayTitle, p.alsoCalled, p.surname,
        p.alsoCalled && p.name ? `${p.name} ${p.alsoCalled}` : '']
        .map(normalizePeopleName).filter(Boolean)
        .forEach((key) => {
          if (!byNormName.has(key)) byNormName.set(key, []);
          if (!byNormName.get(key).includes(p.id)) byNormName.get(key).push(p.id);
        });
    });

    // Arestas: Map id -> Map vizinho -> {kinds:Set, verses:[], events:[]}
    const adjacency = new Map();
    const edge = (a, b) => {
      if (!adjacency.has(a)) adjacency.set(a, new Map());
      if (!adjacency.get(a).has(b)) {
        adjacency.get(a).set(b, { kinds: new Set(), verses: [], events: [] });
      }
      return adjacency.get(a).get(b);
    };
    const link = (a, b, kind, verse = null, eventTitle = '') => {
      if (!a || !b || a === b || !byId.has(a) || !byId.has(b)) return;
      [[a, b], [b, a]].forEach(([x, y]) => {
        const e = edge(x, y);
        e.kinds.add(kind);
        if (verse && e.verses.length < 24
          && !e.verses.some((v) => v[0] === verse[0] && v[1] === verse[1] && v[2] === verse[2])) {
          e.verses.push(verse);
        }
        if (eventTitle && e.events.length < 8 && !e.events.includes(eventTitle)) {
          e.events.push(eventTitle);
        }
      });
    };
    people.forEach((p) => {
      if (!p) return;
      p.fatherIds.concat(p.motherIds).forEach((id) => link(p.id, id, 'filho(a) de'));
      p.spouseIds.forEach((id) => link(p.id, id, 'cônjuge'));
      p.childIds.forEach((id) => link(p.id, id, 'pai/mãe de'));
      p.siblingIds.forEach((id) => link(p.id, id, 'irmão(ã)'));
    });

    // Co-menção no mesmo versículo (índice versículo -> pessoas).
    const versePeople = new Map();
    people.forEach((p) => {
      if (!p) return;
      p.verses.forEach((v) => {
        const key = v.join(':');
        if (!versePeople.has(key)) versePeople.set(key, []);
        versePeople.get(key).push(p.id);
      });
    });
    versePeople.forEach((idsInVerse, key) => {
      if (idsInVerse.length < 2 || idsInVerse.length > 12) return;
      const verse = key.split(':').map(Number);
      for (let i = 0; i < idsInVerse.length; i++) {
        for (let j = i + 1; j < idsInVerse.length; j++) {
          link(idsInVerse[i], idsInVerse[j], 'mesmo versículo', verse);
        }
      }
    });

    // Eventos: participante só resolve com nome único na base.
    let events = [];
    try {
      const eventsPayload = await loadEbAppJson('eventos', 'dados');
      events = (Array.isArray(eventsPayload.events) ? eventsPayload.events : [])
        .map((tuple, i) => {
          if (!Array.isArray(tuple) || !tuple.length) return null;
          const participantNames = (Array.isArray(tuple[6]) ? tuple[6] : [])
            .map((n) => String(n || '').trim()).filter(Boolean);
          const participantIds = [];
          const unresolved = [];
          participantNames.forEach((name) => {
            const hits = byNormName.get(normalizePeopleName(name)) || [];
            if (hits.length === 1) participantIds.push(hits[0]);
            else unresolved.push(name);
          });
          const ranges = (Array.isArray(tuple[5]) ? tuple[5] : [])
            .filter((r) => Array.isArray(r) && r.length >= 3)
            .map((r) => [Number(r[0]), Number(r[1]), Number(r[2])]);
          return {
            id: i + 1,
            title: String(tuple[10] || tuple[0] || '').trim(),
            year: tuple[1] === null || tuple[1] === undefined ? null : Number(tuple[1]),
            ranges, participantNames, participantIds, unresolved,
            places: (Array.isArray(tuple[7]) ? tuple[7] : [])
              .map((n) => String(n || '').trim()).filter(Boolean)
          };
        }).filter(Boolean);
      events.forEach((ev) => {
        const verse = ev.ranges[0] || null;
        for (let i = 0; i < ev.participantIds.length; i++) {
          for (let j = i + 1; j < ev.participantIds.length; j++) {
            link(ev.participantIds[i], ev.participantIds[j], 'mesmo evento', verse, ev.title);
          }
        }
      });
    } catch (err) {
      events = []; // sem EventosTheographic, a rede segue com família + versículos
    }

    cache = { people, byId, byNormName, adjacency, events };
    return cache;
  })();
  try {
    return await cachePromise;
  } finally {
    if (!cache) cachePromise = null;
  }
}

function edgeStrength(e) {
  let score = e.verses.length;
  if ([...e.kinds].some((k) => k !== 'mesmo versículo' && k !== 'mesmo evento')) score += 40;
  if (e.kinds.has('mesmo evento')) score += 15 + e.events.length * 3;
  return score;
}

function edgeSummary(net, fromId, toId) {
  const e = net.adjacency.get(fromId)?.get(toId);
  if (!e) return null;
  return {
    kinds: [...e.kinds],
    verses: e.verses.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]),
    events: e.events.slice(),
    strength: edgeStrength(e)
  };
}

/** Busca pessoas (nome, título de exibição, também chamado, sobrenome). */
export async function searchNetworkPeople(term = '', limit = 24) {
  const net = await loadNetwork();
  const norm = normalizePeopleName(term);
  // Sem termo é a lista para escolher tocando: mais mencionados
  // primeiro, nunca campo vazio esperando grafia exata.
  if (!norm) {
    return net.people.filter(Boolean)
      .slice()
      .sort((a, b) => b.verseCount - a.verseCount
        || personLabel(a).localeCompare(personLabel(b), 'pt'))
      .slice(0, limit)
      .map((person) => ({
        ...person, label: personLabel(person),
        homonyms: homonymsOf(net, person).length
      }));
  }
  const scored = [];
  net.people.forEach((p) => {
    if (!p) return;
    const keys = [p.name, p.displayTitle, p.alsoCalled, p.surname,
      p.alsoCalled ? `${p.name} ${p.alsoCalled}` : '']
      .map(normalizePeopleName).filter(Boolean);
    let rank = 0;
    keys.forEach((key) => {
      if (key === norm) rank = Math.max(rank, 3);
      else if (key.startsWith(norm)) rank = Math.max(rank, 2);
      else if (key.includes(norm)) rank = Math.max(rank, 1);
    });
    if (rank) scored.push({ person: p, rank });
  });
  scored.sort((a, b) => b.rank - a.rank
    || b.person.verseCount - a.person.verseCount
    || personLabel(a.person).localeCompare(personLabel(b.person), 'pt'));
  return scored.slice(0, limit).map(({ person }) => ({
    ...person, label: personLabel(person),
    homonyms: homonymsOf(net, person).length
  }));
}

function homonymsOf(net, person) {
  const ids = net.byNormName.get(normalizePeopleName(person.name)) || [];
  return ids.filter((id) => id !== person.id)
    .map((id) => net.byId.get(id)).filter(Boolean)
    .filter((p) => normalizePeopleName(p.name) === normalizePeopleName(person.name));
}

/**
 * Nomes com homônimos na base, para escolher da lista (Tiago, Maria,
 * José, Judas…): sem termo, os de mais menções primeiro; com termo,
 * filtro tolerante a acento/caixa. `id` é o próprio nome, como a
 * desambiguação o recebe.
 */
export async function listHomonymNames(term = '', limit = 30) {
  const net = await loadNetwork();
  const norm = normalizePeopleName(term);
  const groups = [];
  net.byNormName.forEach((ids, key) => {
    const people = ids.map((id) => net.byId.get(id)).filter(Boolean)
      .filter((p) => normalizePeopleName(p.name) === key);
    if (people.length < 2) return;
    const top = people.slice().sort((a, b) => b.verseCount - a.verseCount)[0];
    groups.push({
      id: top.name, name: top.name, count: people.length,
      mentions: people.reduce((sum, p) => sum + p.verseCount, 0)
    });
  });
  const scored = groups
    .map((group) => {
      if (!norm) return { group, rank: 1 };
      const key = normalizePeopleName(group.name);
      const rank = key === norm ? 3 : key.startsWith(norm) ? 2 : key.includes(norm) ? 1 : 0;
      return { group, rank };
    })
    .filter(({ rank }) => rank > 0);
  scored.sort((a, b) => b.rank - a.rank
    || b.group.mentions - a.group.mentions
    || a.group.name.localeCompare(b.group.name, 'pt'));
  return scored.slice(0, limit).map(({ group }) => group);
}

/** Desambiguação: todas as pessoas com o mesmo nome, com critérios. */
export async function getHomonymGroup(name) {
  const net = await loadNetwork();
  const ids = net.byNormName.get(normalizePeopleName(name)) || [];
  return ids.map((id) => net.byId.get(id)).filter(Boolean)
    .filter((p) => normalizePeopleName(p.name) === normalizePeopleName(name))
    .sort((a, b) => b.verseCount - a.verseCount)
    .map((p) => ({
      ...p, label: personLabel(p),
      criteria: [
        p.alsoCalled ? `também chamado ${p.alsoCalled}` : '',
        p.birthYear !== null || p.deathYear !== null
          ? `${[p.birthYear, p.deathYear].map((y) => (y === null || y === undefined
            ? '?' : y < 0 ? `${Math.abs(y)} a.C.` : `${y} d.C.`)).join(' – ')} (datas aproximadas da base)` : '',
        p.verses.length
          ? `primeira menção em ${formatReference(p.verses[0][0], p.verses[0][1], p.verses[0][2])}` : ''
      ].filter(Boolean),
      certainty: p.displayTitle && p.displayTitle !== p.name
        ? 'distinção nomeada na base' : 'sem distinção nomeada — confira pelos versículos'
    }));
}

/** Vizinhança de 1 pessoa: relações, eventos e lugares. */
export async function getPersonNeighborhood(personId, { kindFilter = '', bookFilter = 0 } = {}) {
  const net = await loadNetwork();
  const person = net.byId.get(Number(personId));
  if (!person) return null;
  const neighbors = [];
  (net.adjacency.get(person.id) || new Map()).forEach((e, neighborId) => {
    const neighbor = net.byId.get(neighborId);
    if (!neighbor) return;
    const summary = edgeSummary(net, person.id, neighborId);
    if (kindFilter === 'familia'
      && !summary.kinds.some((k) => k !== 'mesmo versículo' && k !== 'mesmo evento')) return;
    if (kindFilter === 'evento' && !summary.kinds.includes('mesmo evento')) return;
    if (kindFilter === 'versiculo' && !summary.kinds.includes('mesmo versículo')) return;
    if (bookFilter && !summary.verses.some((v) => v[0] === bookFilter)) return;
    neighbors.push({ person: neighbor, label: personLabel(neighbor), ...summary });
  });
  neighbors.sort((a, b) => b.strength - a.strength
    || a.label.localeCompare(b.label, 'pt'));
  const events = net.events
    .filter((ev) => ev.participantIds.includes(person.id))
    .sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999));
  return {
    person: { ...person, label: personLabel(person) },
    neighbors, events,
    homonyms: homonymsOf(net, person).map((p) => ({ ...p, label: personLabel(p) })),
    eventsAvailable: net.events.length > 0
  };
}

/**
 * Caminho mais curto (BFS) entre 2 pessoas + alternativa de 2 elos
 * mais forte (quando o direto existe, mostra também o intermediário
 * mais ligado aos dois — ex.: Paulo–Barnabé–Marcos).
 */
export async function findPeoplePath(fromId, toId) {
  const net = await loadNetwork();
  const start = Number(fromId); const goal = Number(toId);
  if (!net.byId.has(start) || !net.byId.has(goal)) {
    return { found: false, steps: [], alternative: null };
  }
  const visited = new Map([[start, null]]);
  let frontier = [start];
  let found = start === goal;
  while (!found && frontier.length) {
    const next = [];
    for (const id of frontier) {
      const neighbors = [...(net.adjacency.get(id) || new Map()).entries()]
        .sort((a, b) => edgeStrength(b[1]) - edgeStrength(a[1]));
      for (const [neighborId] of neighbors) {
        if (visited.has(neighborId)) continue;
        visited.set(neighborId, id);
        if (neighborId === goal) { found = true; break; }
        next.push(neighborId);
      }
      if (found) break;
    }
    frontier = next;
  }
  if (!found) return { found: false, steps: [], alternative: null };
  const ids = [];
  let cur = goal;
  while (cur !== null && cur !== undefined) {
    ids.unshift(cur);
    cur = visited.get(cur);
  }
  const buildSteps = (pathIds) => pathIds.map((id, i) => ({
    person: { ...net.byId.get(id), label: personLabel(net.byId.get(id)) },
    edgeFromPrevious: i === 0 ? null : edgeSummary(net, pathIds[i - 1], id)
  }));
  let alternative = null;
  if (ids.length === 2) {
    const fromNeighbors = net.adjacency.get(start) || new Map();
    const toNeighbors = net.adjacency.get(goal) || new Map();
    let best = null;
    fromNeighbors.forEach((e1, midId) => {
      if (midId === goal || !toNeighbors.has(midId)) return;
      const score = edgeStrength(e1) + edgeStrength(toNeighbors.get(midId));
      if (!best || score > best.score) best = { midId, score };
    });
    if (best) alternative = buildSteps([start, best.midId, goal]);
  }
  return { found: true, steps: buildSteps(ids), alternative };
}

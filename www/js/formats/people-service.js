import { nativeBridge } from '../bridge/native-bridge.js';
import { store } from '../core/store.js';
import { appLogger } from '../core/logger.js';

const PEOPLE_DB_PATH_KEY = 'estudo_biblico_people_db_path_v1';

const chapterPeopleCache = new Map();
const personByIdCache = new Map();
const parsedTreeCache = new Map();

let cachedDetectedPath = '';

function extractRows(res) {
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.rows)) return res.rows;
  if (res && Array.isArray(res.results)) return res.results;
  return [];
}

function getField(row, lowerName, fallback = '') {
  if (!row || typeof row !== 'object') return fallback;
  if (row[lowerName] !== undefined && row[lowerName] !== null) return row[lowerName];
  for (const key of Object.keys(row)) {
    if (key.toLowerCase() === lowerName) {
      return row[key] !== undefined && row[key] !== null ? row[key] : fallback;
    }
  }
  return fallback;
}

function toInt(val, fallback = 0) {
  const n = Math.trunc(Number(val));
  return Number.isFinite(n) ? n : fallback;
}

function normalizePersonRow(row) {
  if (!row) return null;
  const id = toInt(getField(row, 'id', 0), 0);
  if (id <= 0) return null;

  return {
    id,
    name: String(getField(row, 'name', '')).trim(),
    gender: String(getField(row, 'gender', '')).trim().toUpperCase(),
    birthYear: String(getField(row, 'birthyear', '')).trim(),
    deathYear: String(getField(row, 'deathyear', '')).trim(),
    birthPlace: String(getField(row, 'birthplace', '')).trim(),
    deathPlace: String(getField(row, 'deathplace', '')).trim(),
    treeId: toInt(getField(row, 'tree_id', 0), 0),
    versesRaw: String(getField(row, 'verses', '')).trim()
  };
}

export function getStoredPeopleDbPath() {
  try {
    return String(window.localStorage.getItem(PEOPLE_DB_PATH_KEY) || '').trim();
  } catch (err) {
    return '';
  }
}

export function setPeopleDbPath(path) {
  const clean = String(path || '').trim();
  cachedDetectedPath = clean;
  clearPeopleCache();
  try {
    if (clean) {
      window.localStorage.setItem(PEOPLE_DB_PATH_KEY, clean);
    } else {
      window.localStorage.removeItem(PEOPLE_DB_PATH_KEY);
    }
  } catch (err) {
    // Ignora se localStorage estiver indisponível
  }
}

export function resolvePeopleDbPath() {
  if (cachedDetectedPath) return cachedDetectedPath;

  const saved = getStoredPeopleDbPath();
  if (saved) {
    cachedDetectedPath = saved;
    return saved;
  }

  // Fallback automático caso o banco de pessoas também esteja listado nos módulos do store
  try {
    const st = store.getState ? store.getState() : {};
    const allMods = [
      ...(Array.isArray(st.modules) ? st.modules : []),
      ...(typeof store.getDictionaries === 'function' ? store.getDictionaries() : [])
    ];
    const hit = allMods.find((m) => {
      if (!m || !m.path) return false;
      const hay = `${m.resourceKind || ''} ${m.formatId || ''} ${m.fileName || ''} ${m.path || ''}`.toLowerCase();
      return m.resourceKind === 'people' || /(?:^|[\\/_.-])(?:people|pessoas|genealog)/i.test(hay);
    });
    if (hit && hit.path) {
      cachedDetectedPath = hit.path;
      return hit.path;
    }
  } catch (err) {
    // Ignora erro de leitura no store
  }

  return '';
}

export function hasPeopleDb() {
  return Boolean(resolvePeopleDbPath());
}

export function clearPeopleCache() {
  chapterPeopleCache.clear();
  personByIdCache.clear();
  parsedTreeCache.clear();
}

async function runPeopleQuery(sql, params = []) {
  const dbPath = resolvePeopleDbPath();
  if (!dbPath) {
    return [];
  }

  if (typeof nativeBridge.queryPeopleDb === 'function') {
    const res = await nativeBridge.queryPeopleDb(dbPath, sql, params);
    return extractRows(res);
  }

  const res = await nativeBridge.queryModule(dbPath, sql, params);
  return extractRows(res);
}

/**
 * Carrega todas as pessoas citadas no capítulo em 1 única consulta SQL,
 * devolvendo um Map<verseNumber, PersonSummary[]>.
 */
export async function getChapterPeopleMap(book, chapter) {
  const b = toInt(book, 0);
  const c = toInt(chapter, 0);
  if (b <= 0 || c <= 0) return new Map();

  const dbPath = resolvePeopleDbPath();
  if (!dbPath) return new Map();

  const cacheKey = `${dbPath}::${b}:${c}`;
  if (chapterPeopleCache.has(cacheKey)) {
    return chapterPeopleCache.get(cacheKey);
  }

  const sql =
    'SELECT v.verse AS verse, p.id AS id, p.name AS name, p.gender AS gender, ' +
    'p.birthyear AS birthyear, p.deathyear AS deathyear, ' +
    'p.birthplace AS birthplace, p.deathplace AS deathplace, p.tree_id AS tree_id ' +
    'FROM verse v ' +
    'JOIN people p ON p.id = v.person_id ' +
    'WHERE v.book = ? AND v.chapter = ? ' +
    'ORDER BY v.verse ASC, p.name COLLATE NOCASE ASC';

  try {
    const rows = await runPeopleQuery(sql, [b, c]);
    const byVerse = new Map();

    for (const row of rows) {
      const verseNum = toInt(getField(row, 'verse', 0), 0);
      const person = normalizePersonRow(row);
      if (verseNum <= 0 || !person) continue;

      let list = byVerse.get(verseNum);
      if (!list) {
        list = [];
        byVerse.set(verseNum, list);
      }
      if (!list.some((item) => item.id === person.id)) {
        list.push(person);
      }
    }

    if (chapterPeopleCache.size > 60) {
      const oldestKey = chapterPeopleCache.keys().next().value;
      if (oldestKey !== undefined) chapterPeopleCache.delete(oldestKey);
    }
    chapterPeopleCache.set(cacheKey, byVerse);
    return byVerse;
  } catch (err) {
    appLogger.warn('PEOPLE_DB', `Falha ao carregar pessoas de ${b}:${c}`, err);
    return new Map();
  }
}

export async function getPeopleForVerse(book, chapter, verse) {
  const v = toInt(verse, 0);
  if (v <= 0) return [];
  const map = await getChapterPeopleMap(book, chapter);
  return map.get(v) || [];
}

export async function getPersonById(personId) {
  const pid = toInt(personId, 0);
  if (pid <= 0) return null;

  const dbPath = resolvePeopleDbPath();
  if (!dbPath) return null;

  const cacheKey = `${dbPath}::${pid}`;
  if (personByIdCache.has(cacheKey)) {
    return personByIdCache.get(cacheKey);
  }

  const sql =
    'SELECT id, name, gender, birthyear, deathyear, birthplace, deathplace, tree_id, verses ' +
    'FROM people WHERE id = ? LIMIT 1';

  try {
    const rows = await runPeopleQuery(sql, [pid]);
    const person = rows.length ? normalizePersonRow(rows[0]) : null;
    if (person) {
      personByIdCache.set(cacheKey, person);
    }
    return person;
  } catch (err) {
    appLogger.warn('PEOPLE_DB', `Falha ao carregar detalhes da pessoa #${pid}`, err);
    return null;
  }
}

export async function searchPeople(query, limit = 60) {
  const clean = String(query || '').trim();
  const dbPath = resolvePeopleDbPath();
  if (!dbPath) return [];

  const maxRows = Math.max(10, Math.min(toInt(limit, 60), 150));
  const sql = clean
    ? 'SELECT id, name, gender, birthyear, deathyear, birthplace, deathplace, tree_id ' +
      'FROM people WHERE name LIKE ? ' +
      'ORDER BY CASE WHEN name LIKE ? THEN 0 ELSE 1 END, name COLLATE NOCASE ASC LIMIT ?'
    : 'SELECT id, name, gender, birthyear, deathyear, birthplace, deathplace, tree_id ' +
      'FROM people ORDER BY name COLLATE NOCASE ASC LIMIT ?';

  const params = clean ? [`%${clean}%`, `${clean}%`, maxRows] : [maxRows];

  try {
    const rows = await runPeopleQuery(sql, params);
    return rows.map(normalizePersonRow).filter(Boolean);
  } catch (err) {
    appLogger.warn('PEOPLE_DB', `Falha ao pesquisar pessoas por "${clean}"`, err);
    return [];
  }
}

function indexTreeNodes(rawNode, parentId = 0, depth = 0, ctx = null) {
  const target = ctx || {
    nodesById: new Map(),
    parentById: new Map(),
    depthById: new Map(),
    descendantCountById: new Map(),
    totalNodes: 0
  };

  if (!rawNode || typeof rawNode !== 'object') return null;

  const id = toInt(rawNode.id, 0);
  const name = String(rawNode.name || '').trim();
  const rawChildren = Array.isArray(rawNode.children) ? rawNode.children : [];

  const node = {
    id,
    name,
    depth,
    parentId,
    children: []
  };

  target.totalNodes++;
  if (id > 0 && !target.nodesById.has(id)) {
    target.nodesById.set(id, node);
    target.parentById.set(id, parentId);
    target.depthById.set(id, depth);
  }

  let descCount = 0;
  for (const childRaw of rawChildren) {
    const child = indexTreeNodes(childRaw, id, depth + 1, target);
    if (child) {
      node.children.push(child);
      descCount += 1 + (target.descendantCountById.get(child.id) || 0);
    }
  }

  node.descendantCount = descCount;
  if (id > 0) {
    target.descendantCountById.set(id, descCount);
  }

  return node;
}

export async function getFamilyTreeById(treeId) {
  const tid = toInt(treeId, 0);
  if (tid <= 0) return null;

  const dbPath = resolvePeopleDbPath();
  if (!dbPath) return null;

  const cacheKey = `${dbPath}::tree::${tid}`;
  if (parsedTreeCache.has(cacheKey)) {
    return parsedTreeCache.get(cacheKey);
  }

  try {
    const rows = await runPeopleQuery('SELECT id, tree FROM family_tree WHERE id = ? LIMIT 1', [tid]);
    if (!rows.length) return null;

    const rawJson = String(getField(rows[0], 'tree', '')).trim();
    if (!rawJson) return null;

    const parsed = JSON.parse(rawJson);
    const indexCtx = {
      nodesById: new Map(),
      parentById: new Map(),
      depthById: new Map(),
      descendantCountById: new Map(),
      totalNodes: 0
    };
    const root = indexTreeNodes(parsed, 0, 0, indexCtx);
    if (!root) return null;

    const record = {
      id: tid,
      root,
      nodesById: indexCtx.nodesById,
      parentById: indexCtx.parentById,
      depthById: indexCtx.depthById,
      totalNodes: indexCtx.totalNodes
    };

    if (parsedTreeCache.size > 30) {
      const oldestKey = parsedTreeCache.keys().next().value;
      if (oldestKey !== undefined) parsedTreeCache.delete(oldestKey);
    }
    parsedTreeCache.set(cacheKey, record);
    return record;
  } catch (err) {
    appLogger.warn('PEOPLE_DB', `Falha ao carregar árvore genealógica #${tid}`, err);
    return null;
  }
}

export function getLineagePathIds(treeRecord, personId) {
  const pid = toInt(personId, 0);
  if (!treeRecord || !treeRecord.nodesById || !treeRecord.nodesById.has(pid)) {
    return [];
  }

  const path = [];
  const visited = new Set();
  let cur = pid;

  while (cur > 0 && !visited.has(cur)) {
    visited.add(cur);
    path.push(cur);
    cur = treeRecord.parentById.get(cur) || 0;
  }

  path.reverse();
  return path;
}

export function parseVersesString(versesRaw) {
  const raw = String(versesRaw || '').trim();
  if (!raw) return [];
  return raw
    .split(/\s*,\s*/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function formatBiblicalYear(rawYear) {
  const txt = String(rawYear || '').trim();
  if (!txt) return '';
  return txt
    .replace(/\bBC\b/gi, 'a.C.')
    .replace(/\bAD\b/gi, 'd.C.')
    .replace(/^0+(?=\d)/, '');
}

export function formatGenderLabel(gender) {
  const g = String(gender || '').trim().toUpperCase();
  if (g === 'M') return 'Masculino';
  if (g === 'F') return 'Feminino';
  return '';
}

export async function getPersonLineageContext(personId) {
  const person = await getPersonById(personId);
  if (!person) return null;

  const parsedVerses = parseVersesString(person.versesRaw);
  const treeRecord = person.treeId > 0 ? await getFamilyTreeById(person.treeId) : null;

  if (!treeRecord || !treeRecord.nodesById.has(person.id)) {
    return {
      person,
      treeRecord: null,
      node: null,
      pathIds: [person.id],
      parentNode: null,
      siblingNodes: [],
      childNodes: [],
      parsedVerses
    };
  }

  const node = treeRecord.nodesById.get(person.id);
  const pathIds = getLineagePathIds(treeRecord, person.id);
  const parentId = treeRecord.parentById.get(person.id) || 0;
  const parentNode = parentId > 0 ? (treeRecord.nodesById.get(parentId) || null) : null;
  const siblingNodes = parentNode
    ? parentNode.children.filter((c) => c.id !== person.id)
    : [];
  const childNodes = Array.isArray(node.children) ? node.children : [];

  return {
    person,
    treeRecord,
    node,
    pathIds,
    parentNode,
    siblingNodes,
    childNodes,
    parsedVerses
  };
}

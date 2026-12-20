/**
 * Banco IndexedDB Isolado da Área Exegese (`estudo_biblico_exegesis_annotations_v1`).
 * - 100% isolado dos leitores padrão (Bíblia, Comentário, Dicionário e Biblioteca) e
 *   nunca altera nenhum arquivo original do usuário.
 * - Armazena:
 *   1. `marks`: Marcações simultâneas combináveis em 4 camadas independentes
 *      (Realce/Marca-texto, Cor da letra, Caixa em torno e Linha abaixo com 4 estilos).
 *   2. `notes`: Notas ricas multi-âncora (versículo, intervalo, porção de versículo,
 *      capítulo, livro, termo de dicionário, código Strong, qualquer palavra no texto,
 *      seção de comentário, livro/página/capítulo da Biblioteca e vínculo entre notas).
 *   3. `presets`: Combinações rápidas de estilos criadas pelo usuário (+ 5 presets iniciais).
 *   4. `edits`: Edições opcionais feitas sobre o texto dentro da réplica da Exegese
 *      (sem alterar nada fora da Exegese).
 */

const DB_NAME = 'estudo_biblico_exegesis_annotations_v1';
const DB_VERSION = 1;
const FALLBACK_KEY = 'estudo_biblico_exegesis_annotations_fb_v1';

export const MARK_HIGHLIGHT_COLORS = Object.freeze([
  { id: 'yellow', label: 'Amarelo', swatch: '#facc15' },
  { id: 'green', label: 'Verde', swatch: '#4ade80' },
  { id: 'blue', label: 'Azul', swatch: '#60a5fa' },
  { id: 'pink', label: 'Rosa', swatch: '#f472b6' },
  { id: 'orange', label: 'Laranja', swatch: '#fb923c' },
  { id: 'purple', label: 'Roxo', swatch: '#c084fc' },
  { id: 'cyan', label: 'Ciano', swatch: '#22d3ee' },
  { id: 'gray', label: 'Cinza', swatch: '#94a3b8' }
]);

export const MARK_ACCENT_COLORS = Object.freeze([
  { id: 'red', label: 'Vermelho', swatch: '#dc2626' },
  { id: 'blue', label: 'Azul', swatch: '#2563eb' },
  { id: 'green', label: 'Verde', swatch: '#16a34a' },
  { id: 'amber', label: 'Âmbar', swatch: '#d97706' },
  { id: 'purple', label: 'Roxo', swatch: '#7c3aed' },
  { id: 'magenta', label: 'Magenta', swatch: '#be185d' },
  { id: 'teal', label: 'Petróleo', swatch: '#0d9488' },
  { id: 'gray', label: 'Grafite', swatch: '#64748b' }
]);

export const MARK_BOX_STYLES = Object.freeze([
  { id: 'solid', label: 'Contínua' },
  { id: 'dashed', label: 'Tracejada' },
  { id: 'double', label: 'Dupla' }
]);

export const MARK_UNDERLINE_STYLES = Object.freeze([
  { id: 'solid', label: 'Simples' },
  { id: 'double', label: 'Dupla' },
  { id: 'dotted', label: 'Pontilhada' },
  { id: 'wavy', label: 'Ondulada' }
]);

export const NOTE_ANCHOR_TYPES = Object.freeze([
  { id: 'verse', label: 'Versículo' },
  { id: 'verse_range', label: 'Intervalo de versículos' },
  { id: 'verse_portion', label: 'Porção do versículo' },
  { id: 'chapter', label: 'Capítulo inteiro' },
  { id: 'book', label: 'Livro inteiro' },
  { id: 'dictionary_term', label: 'Termo de Dicionário' },
  { id: 'strong', label: 'Código Strong / Lema' },
  { id: 'word', label: 'Palavra / Trecho' },
  { id: 'commentary', label: 'Seção de Comentário' },
  { id: 'library_book', label: 'Livro da Biblioteca' },
  { id: 'note_link', label: 'Outra Nota' }
]);

export const DEFAULT_STYLE_PRESETS = Object.freeze([
  {
    id: 'preset_key_term',
    name: 'Palavra-chave',
    builtIn: true,
    styles: { highlightColor: 'yellow', textColor: '', boxColor: 'amber', boxStyle: 'solid', underlineColor: '', underlineStyle: 'solid' }
  },
  {
    id: 'preset_verb_action',
    name: 'Verbo / Ação',
    builtIn: true,
    styles: { highlightColor: '', textColor: 'red', boxColor: '', boxStyle: 'solid', underlineColor: 'red', underlineStyle: 'double' }
  },
  {
    id: 'preset_promise',
    name: 'Promessa',
    builtIn: true,
    styles: { highlightColor: 'green', textColor: '', boxColor: '', boxStyle: 'solid', underlineColor: 'green', underlineStyle: 'solid' }
  },
  {
    id: 'preset_contrast',
    name: 'Contraste / Alerta',
    builtIn: true,
    styles: { highlightColor: '', textColor: 'purple', boxColor: 'purple', boxStyle: 'dashed', underlineColor: 'magenta', underlineStyle: 'wavy' }
  },
  {
    id: 'preset_christology',
    name: 'Cristologia / Deus',
    builtIn: true,
    styles: { highlightColor: 'blue', textColor: 'blue', boxColor: '', boxStyle: 'solid', underlineColor: 'teal', underlineStyle: 'dotted' }
  }
]);

const VALID_HL = new Set(MARK_HIGHLIGHT_COLORS.map((c) => c.id));
const VALID_ACC = new Set(MARK_ACCENT_COLORS.map((c) => c.id));
const VALID_BOX_ST = new Set(MARK_BOX_STYLES.map((s) => s.id));
const VALID_UND_ST = new Set(MARK_UNDERLINE_STYLES.map((s) => s.id));

let dbPromise = null;
let fallbackCache = null;
const changeListeners = new Set();

function genId(prefix = 'exg') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function normPath(p) {
  let s = String(p || '').trim();
  if (s.startsWith('/storage/emulated/0/')) {
    s = `/sdcard/${s.slice('/storage/emulated/0/'.length)}`;
  }
  return s.toLowerCase();
}

const isHexColor = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

export function normalizeMarkStyles(raw = {}) {
  const s = raw && typeof raw === 'object' ? raw : {};
  return {
    // CAN-5: cor hex da barra de canetas é preservada junto dos ids legados.
    highlightColor: (VALID_HL.has(s.highlightColor) || isHexColor(s.highlightColor)) ? s.highlightColor : '',
    textColor: (VALID_ACC.has(s.textColor) || isHexColor(s.textColor)) ? s.textColor : '',
    boxColor: (VALID_ACC.has(s.boxColor) || isHexColor(s.boxColor)) ? s.boxColor : '',
    boxStyle: VALID_BOX_ST.has(s.boxStyle) ? s.boxStyle : 'solid',
    underlineColor: (VALID_ACC.has(s.underlineColor) || isHexColor(s.underlineColor)) ? s.underlineColor : '',
    underlineStyle: VALID_UND_ST.has(s.underlineStyle) ? s.underlineStyle : 'solid'
  };
}

export function hasAnyMarkStyle(styles) {
  const s = normalizeMarkStyles(styles);
  return Boolean(s.highlightColor || s.textColor || s.boxColor || s.underlineColor);
}

/**
 * Gera a chave canônica de destino para marcações e edições isoladas dentro da Exegese.
 */
export function buildExegesisTargetKey({
  resourceKind = 'bible',
  modulePath = '',
  book = 0,
  chapter = 0,
  verse = 0,
  sectionKey = '',
  entryWord = '',
  pageNumber = 0,
  chapterIndex = -1
} = {}) {
  const rk = String(resourceKind || 'bible').toLowerCase().trim();
  const mp = normPath(modulePath);

  if (rk === 'bible') {
    return `bible|${mp}|${Number(book) || 0}|${Number(chapter) || 0}|${Number(verse) || 0}`;
  }
  if (rk === 'commentary') {
    const sk = String(sectionKey || `${Number(book) || 0}:${Number(chapter) || 0}:${Number(verse) || 0}`).trim();
    return `commentary|${mp}|${sk}`;
  }
  if (rk === 'dictionary') {
    return `dictionary|${mp}|${String(entryWord || '').trim().toLowerCase()}`;
  }
  if (rk === 'library_pdf') {
    return `library_pdf|${mp}|p${Math.max(1, Number(pageNumber) || 1)}`;
  }
  if (rk === 'library_epub') {
    return `library_epub|${mp}|c${Math.max(0, Number(chapterIndex) || 0)}`;
  }
  return `${rk}|${mp}|${String(sectionKey || entryWord || '')}`;
}

export function onExegesisAnnotationsChanged(listener) {
  if (typeof listener !== 'function') return () => {};
  changeListeners.add(listener);
  return () => changeListeners.delete(listener);
}

function notifyChanged(detail = {}) {
  for (const fn of changeListeners) {
    try { fn(detail); } catch (err) { /* noop */ }
  }
}

function readFallback() {
  if (fallbackCache) return fallbackCache;
  try {
    const raw = window.localStorage.getItem(FALLBACK_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        fallbackCache = {
          marks: Array.isArray(parsed.marks) ? parsed.marks : [],
          notes: Array.isArray(parsed.notes) ? parsed.notes : [],
          presets: Array.isArray(parsed.presets) ? parsed.presets : [],
          edits: Array.isArray(parsed.edits) ? parsed.edits : []
        };
        return fallbackCache;
      }
    }
  } catch (err) {
    // segue para vazio
  }
  fallbackCache = { marks: [], notes: [], presets: [], edits: [] };
  return fallbackCache;
}

function writeFallback() {
  if (!fallbackCache) return;
  try {
    window.localStorage.setItem(FALLBACK_KEY, JSON.stringify(fallbackCache));
  } catch (err) {
    // ignora
  }
}

function openDb() {
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === 'undefined') {
    dbPromise = Promise.resolve(null);
    return dbPromise;
  }

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (ev) => {
        const db = ev.target.result;
        if (!db.objectStoreNames.contains('marks')) {
          const ms = db.createObjectStore('marks', { keyPath: 'id' });
          ms.createIndex('by_target', 'targetKey', { unique: false });
          ms.createIndex('by_kind', 'resourceKind', { unique: false });
          ms.createIndex('by_updated', 'updatedAt', { unique: false });
        }
        if (!db.objectStoreNames.contains('notes')) {
          const ns = db.createObjectStore('notes', { keyPath: 'id' });
          ns.createIndex('by_updated', 'updatedAt', { unique: false });
        }
        if (!db.objectStoreNames.contains('presets')) {
          db.createObjectStore('presets', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('edits')) {
          const es = db.createObjectStore('edits', { keyPath: 'targetKey' });
          es.createIndex('by_kind', 'resourceKind', { unique: false });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        // Se a conexão fechar (outra aba atualizou a versão), a próxima
        // chamada reabre em vez de reusar um banco morto.
        db.onclose = () => { dbPromise = null; };
        db.onversionchange = () => { try { db.close(); } catch (err) { /* noop */ } dbPromise = null; };
        resolve(db);
      };
      req.onerror = () => {
        // A5: não cachear a falha para sempre — a próxima chamada tenta
        // de novo em vez de cair no fallback local até reiniciar o app.
        dbPromise = null;
        resolve(null);
      };
      req.onblocked = () => { dbPromise = null; resolve(null); };
    } catch (err) {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

function idbGetAll(db, storeName) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
    req.onerror = () => reject(req.error);
  });
}

function idbGetByIndex(db, storeName, indexName, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const idx = tx.objectStore(storeName).index(indexName);
    const req = idx.getAll(value);
    req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
    req.onerror = () => reject(req.error);
  });
}

function idbGetOne(db, storeName, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

// Resolve só no tx.oncomplete: req.onsuccess ainda pode abortar na
// confirmação da transação, e quem chamou já teria avisado "salvo".
function idbPut(db, storeName, record) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.oncomplete = () => resolve(record);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Gravação cancelada.'));
    tx.objectStore(storeName).put(record);
  });
}

function idbDelete(db, storeName, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Exclusão cancelada.'));
    tx.objectStore(storeName).delete(key);
  });
}

// ============================================================================
// 1. MARCAÇÕES SIMULTÂNEAS (4 CAMADAS COMBINÁVEIS)
// ============================================================================

export async function getMarksForTarget(targetKey) {
  const key = String(targetKey || '').trim();
  if (!key) return [];
  const db = await openDb();
  if (!db) {
    return readFallback().marks.filter((m) => m.targetKey === key);
  }
  const list = await idbGetByIndex(db, 'marks', 'by_target', key).catch(() => []);
  return list.sort((a, b) => (a.startOffset - b.startOffset) || (a.createdAt - b.createdAt));
}

export async function getMarksByTargetKeys(targetKeys = []) {
  const keys = Array.from(new Set((Array.isArray(targetKeys) ? targetKeys : []).filter(Boolean)));
  const map = new Map();
  if (!keys.length) return map;

  const db = await openDb();
  if (!db) {
    const all = readFallback().marks;
    const keySet = new Set(keys);
    for (const m of all) {
      if (!keySet.has(m.targetKey)) continue;
      if (!map.has(m.targetKey)) map.set(m.targetKey, []);
      map.get(m.targetKey).push(m);
    }
    return map;
  }

  await Promise.all(keys.map(async (k) => {
    const rows = await idbGetByIndex(db, 'marks', 'by_target', k).catch(() => []);
    if (rows.length) {
      rows.sort((a, b) => (a.startOffset - b.startOffset) || (a.createdAt - b.createdAt));
      map.set(k, rows);
    }
  }));
  return map;
}

export async function listAllExegesisMarks() {
  const db = await openDb();
  if (!db) return readFallback().marks.slice();
  const list = await idbGetAll(db, 'marks').catch(() => []);
  return list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function saveExegesisMark(input = {}) {
  const targetKey = String(input.targetKey || buildExegesisTargetKey(input)).trim();
  if (!targetKey) throw new Error('Alvo inválido para marcação.');

  const styles = normalizeMarkStyles(input.styles || input);
  if (!hasAnyMarkStyle(styles)) {
    throw new Error('Escolha pelo menos um estilo de marcação (realce, cor da letra, caixa ou linha abaixo).');
  }

  const now = Date.now();
  const startOffset = Math.max(0, Math.trunc(Number(input.startOffset) || 0));
  const endOffset = Math.max(startOffset, Math.trunc(Number(input.endOffset) || startOffset));
  const pdfRects = Array.isArray(input.pdfRects)
    ? input.pdfRects
        .filter((r) => r && Number.isFinite(Number(r.w)) && Number(r.w) > 0)
        .map((r) => ({
          x: Number(Number(r.x || 0).toFixed(4)),
          y: Number(Number(r.y || 0).toFixed(4)),
          w: Number(Number(r.w || 0).toFixed(4)),
          h: Number(Number(r.h || 0).toFixed(4))
        }))
    : [];

  // Se já existe uma marcação exatamente no mesmo intervalo desse target, mescla os 4 estilos!
  const existing = await getMarksForTarget(targetKey);
  const exactMatch = !input.id
    ? existing.find((m) => m.startOffset === startOffset && m.endOffset === endOffset && !pdfRects.length)
    : existing.find((m) => m.id === input.id);

  let finalStyles = styles;
  if (exactMatch && input.mergeStyles !== false) {
    const prev = normalizeMarkStyles(exactMatch.styles);
    finalStyles = {
      highlightColor: styles.highlightColor || prev.highlightColor,
      textColor: styles.textColor || prev.textColor,
      boxColor: styles.boxColor || prev.boxColor,
      boxStyle: styles.boxColor ? styles.boxStyle : prev.boxStyle,
      underlineColor: styles.underlineColor || prev.underlineColor,
      underlineStyle: styles.underlineColor ? styles.underlineStyle : prev.underlineStyle
    };
  }

  const record = {
    id: (exactMatch && exactMatch.id) || String(input.id || genId('mk')),
    targetKey,
    resourceKind: String(input.resourceKind || 'bible').toLowerCase(),
    modulePath: String(input.modulePath || ''),
    moduleLabel: String(input.moduleLabel || ''),
    book: Number(input.book) || 0,
    chapter: Number(input.chapter) || 0,
    verse: Number(input.verse) || 0,
    entryWord: String(input.entryWord || ''),
    pageNumber: Number(input.pageNumber) || 0,
    chapterIndex: input.chapterIndex !== undefined ? Number(input.chapterIndex) : -1,
    startOffset,
    endOffset,
    quote: String(input.quote || '').slice(0, 500),
    styles: finalStyles,
    pdfRects,
    createdAt: (exactMatch && exactMatch.createdAt) || now,
    updatedAt: now
  };

  const db = await openDb();
  if (!db) {
    const fb = readFallback();
    const idx = fb.marks.findIndex((m) => m.id === record.id);
    if (idx >= 0) fb.marks[idx] = record;
    else fb.marks.push(record);
    writeFallback();
  } else {
    await idbPut(db, 'marks', record);
  }

  notifyChanged({ kind: 'marks', targetKey, id: record.id });
  return record;
}

export async function deleteExegesisMark(markId) {
  const id = String(markId || '').trim();
  if (!id) return false;
  const db = await openDb();
  if (!db) {
    const fb = readFallback();
    fb.marks = fb.marks.filter((m) => m.id !== id);
    writeFallback();
  } else {
    await idbDelete(db, 'marks', id);
  }
  notifyChanged({ kind: 'marks', deletedId: id });
  return true;
}

export async function clearMarksInRange(targetKey, startOffset, endOffset) {
  const list = await getMarksForTarget(targetKey);
  const s = Math.max(0, Math.trunc(Number(startOffset) || 0));
  const e = Math.max(s, Math.trunc(Number(endOffset) || s));
  let removed = 0;

  for (const m of list) {
    const overlaps = (m.endOffset > s && m.startOffset < e) || (s === e && m.startOffset <= s && m.endOffset >= s);
    if (overlaps) {
      await deleteExegesisMark(m.id);
      removed++;
    }
  }
  return removed;
}

// ============================================================================
// 2. PRESETS DE ESTILOS COMBINÁVEIS
// ============================================================================

export async function listStylePresets() {
  const db = await openDb();
  const custom = db
    ? await idbGetAll(db, 'presets').catch(() => [])
    : readFallback().presets.slice();
  return [...DEFAULT_STYLE_PRESETS, ...custom];
}

export async function saveStylePreset(name, styles) {
  const cleanName = String(name || '').trim().slice(0, 40);
  const normStyles = normalizeMarkStyles(styles);
  if (!cleanName) throw new Error('Informe um nome para o estilo rápido.');
  if (!hasAnyMarkStyle(normStyles)) throw new Error('Escolha ao menos um estilo.');

  const rec = {
    id: genId('prs'),
    name: cleanName,
    builtIn: false,
    styles: normStyles,
    createdAt: Date.now()
  };

  const db = await openDb();
  if (!db) {
    readFallback().presets.push(rec);
    writeFallback();
  } else {
    await idbPut(db, 'presets', rec);
  }
  notifyChanged({ kind: 'presets', id: rec.id });
  return rec;
}

export async function deleteStylePreset(presetId) {
  const id = String(presetId || '').trim();
  if (!id || id.startsWith('preset_')) return false;
  const db = await openDb();
  if (!db) {
    const fb = readFallback();
    fb.presets = fb.presets.filter((p) => p.id !== id);
    writeFallback();
  } else {
    await idbDelete(db, 'presets', id);
  }
  notifyChanged({ kind: 'presets', deletedId: id });
  return true;
}

// ============================================================================
// 3. NOTAS MULTI-ÂNCORA (VERSÍCULO, PORÇÃO, CAPÍTULO, LIVRO, DICIONÁRIO,
//    STRONG, PALAVRA, COMENTÁRIO, BIBLIOTECA E VÍNCULO ENTRE NOTAS)
// ============================================================================

function sanitizeAnchor(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const type = String(raw.type || '').trim();
  if (!type) return null;

  const anchor = {
    id: String(raw.id || genId('anc')),
    type,
    label: String(raw.label || '').trim(),
    resourceKind: String(raw.resourceKind || '').trim(),
    modulePath: String(raw.modulePath || '').trim(),
    moduleLabel: String(raw.moduleLabel || '').trim(),
    book: Number(raw.book) || 0,
    chapter: Number(raw.chapter) || 0,
    verse: Number(raw.verse) || 0,
    verseEnd: Number(raw.verseEnd) || 0,
    startOffset: Math.max(0, Math.trunc(Number(raw.startOffset) || 0)),
    endOffset: Math.max(0, Math.trunc(Number(raw.endOffset) || 0)),
    quote: String(raw.quote || '').trim().slice(0, 320),
    word: String(raw.word || '').trim(),
    strongCode: String(raw.strongCode || '').trim().toUpperCase(),
    bookPath: String(raw.bookPath || '').trim(),
    bookTitle: String(raw.bookTitle || '').trim(),
    pageNumber: Number(raw.pageNumber) || 0,
    chapterIndex: raw.chapterIndex !== undefined ? Number(raw.chapterIndex) : -1,
    linkedNoteId: String(raw.linkedNoteId || '').trim()
  };

  return anchor;
}

export async function listAllExegesisNotes() {
  const db = await openDb();
  const list = db
    ? await idbGetAll(db, 'notes').catch(() => [])
    : readFallback().notes.slice();
  return list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function getExegesisNoteById(noteId) {
  const id = String(noteId || '').trim();
  if (!id) return null;
  const db = await openDb();
  if (!db) {
    return readFallback().notes.find((n) => n.id === id) || null;
  }
  return idbGetOne(db, 'notes', id).catch(() => null);
}

export async function saveExegesisNote(input = {}) {
  // updatedAt opcional: a área Notas grava o mesmo carimbo no cache
  // local (HTML rico) e aqui, para o HTML não parecer "mais velho".
  const now = Number(input.updatedAt) > 0 ? Number(input.updatedAt) : Date.now();
  const existing = input.id ? await getExegesisNoteById(input.id) : null;
  const anchors = Array.isArray(input.anchors)
    ? input.anchors.map(sanitizeAnchor).filter(Boolean)
    : (existing && Array.isArray(existing.anchors) ? existing.anchors : []);

  const tags = Array.isArray(input.tags)
    ? input.tags.map((t) => String(t || '').trim()).filter(Boolean)
    : String(input.tags || '')
        .split(/[;,]/)
        .map((t) => t.trim())
        .filter(Boolean);

  const record = {
    id: (existing && existing.id) || String(input.id || genId('nt')),
    title: String(input.title || '').trim() || 'Nota de Exegese',
    body: String(input.body || '').trim(),
    tags: Array.from(new Set(tags)).slice(0, 20),
    anchors,
    // Data/hora da nota editaveis pelo Fabio (20/12/2026): quem chama
    // pode passar createdAt; sem ele, vale o da nota existente ou agora.
    createdAt: Number(input.createdAt) > 0
      ? Number(input.createdAt)
      : ((existing && existing.createdAt) || now),
    updatedAt: now
  };

  const db = await openDb();
  if (!db) {
    const fb = readFallback();
    const idx = fb.notes.findIndex((n) => n.id === record.id);
    if (idx >= 0) fb.notes[idx] = record;
    else fb.notes.push(record);
    writeFallback();
  } else {
    await idbPut(db, 'notes', record);
  }

  notifyChanged({ kind: 'notes', id: record.id });
  return record;
}

export async function deleteExegesisNote(noteId) {
  const id = String(noteId || '').trim();
  if (!id) return false;
  const db = await openDb();
  if (!db) {
    const fb = readFallback();
    fb.notes = fb.notes.filter((n) => n.id !== id);
    writeFallback();
  } else {
    await idbDelete(db, 'notes', id);
  }
  notifyChanged({ kind: 'notes', deletedId: id });
  return true;
}

/**
 * Consulta notas agrupadas para um capítulo bíblico na Exegese:
 * - bookNotes: notas ancoradas ao livro inteiro
 * - chapterNotes: notas ancoradas ao capítulo inteiro
 * - byVerse: Map<verseNum, Note[]> (inclui `verse`, `verse_range`, `verse_portion` e `word` no versículo)
 */
export async function getNotesForBibleChapter(book, chapter) {
  const b = Number(book) || 0;
  const c = Number(chapter) || 0;
  const all = await listAllExegesisNotes();

  const bookNotes = [];
  const chapterNotes = [];
  const byVerse = new Map();

  const addToVerse = (vNum, note) => {
    if (vNum <= 0) return;
    if (!byVerse.has(vNum)) byVerse.set(vNum, []);
    const arr = byVerse.get(vNum);
    if (!arr.some((x) => x.id === note.id)) arr.push(note);
  };

  for (const note of all) {
    const anchors = Array.isArray(note.anchors) ? note.anchors : [];
    let addedBook = false;
    let addedChapter = false;

    for (const a of anchors) {
      if (!a) continue;
      if (a.type === 'book' && a.book === b && !addedBook) {
        bookNotes.push(note);
        addedBook = true;
      } else if (a.type === 'chapter' && a.book === b && a.chapter === c && !addedChapter) {
        chapterNotes.push(note);
        addedChapter = true;
      } else if (a.type === 'verse' && a.book === b && a.chapter === c && a.verse > 0) {
        addToVerse(a.verse, note);
      } else if (a.type === 'verse_portion' && a.book === b && a.chapter === c && a.verse > 0) {
        addToVerse(a.verse, note);
      } else if (a.type === 'verse_range' && a.book === b && a.chapter === c && a.verse > 0) {
        const vEnd = Math.max(a.verse, a.verseEnd || a.verse);
        for (let vn = a.verse; vn <= Math.min(vEnd, a.verse + 60); vn++) {
          addToVerse(vn, note);
        }
      } else if (a.type === 'word' && a.resourceKind === 'bible' && a.book === b && a.chapter === c && a.verse > 0) {
        addToVerse(a.verse, note);
      }
    }
  }

  return { bookNotes, chapterNotes, byVerse };
}

/**
 * Consulta notas vinculadas a qualquer contexto (Dicionário, Strong, Comentário, Biblioteca ou Palavra).
 */
export async function getNotesForContext({
  resourceKind = '',
  modulePath = '',
  book = 0,
  chapter = 0,
  verse = 0,
  word = '',
  strongCode = '',
  bookPath = '',
  pageNumber = 0,
  chapterIndex = -1
} = {}) {
  const all = await listAllExegesisNotes();
  const rk = String(resourceKind || '').toLowerCase();
  const mpNorm = normPath(modulePath);
  const wordLow = String(word || '').trim().toLowerCase();
  const strongUp = String(strongCode || '').trim().toUpperCase();
  const bpNorm = normPath(bookPath);

  return all.filter((note) => {
    const anchors = Array.isArray(note.anchors) ? note.anchors : [];
    return anchors.some((a) => {
      if (!a) return false;
      if (strongUp && a.type === 'strong' && a.strongCode === strongUp) return true;
      if (rk === 'dictionary') {
        if (a.type === 'dictionary_term' && wordLow && a.word.toLowerCase() === wordLow) {
          return !a.modulePath || !mpNorm || normPath(a.modulePath) === mpNorm;
        }
        if (a.type === 'word' && a.resourceKind === 'dictionary' && wordLow && a.word.toLowerCase() === wordLow) {
          return true;
        }
      }
      if (rk === 'commentary') {
        if (a.type === 'commentary' && a.book === Number(book) && a.chapter === Number(chapter)) {
          return (!a.verse || !Number(verse) || a.verse === Number(verse)) &&
            (!a.modulePath || !mpNorm || normPath(a.modulePath) === mpNorm);
        }
        if (a.type === 'word' && a.resourceKind === 'commentary' && a.book === Number(book) && a.chapter === Number(chapter)) {
          return true;
        }
      }
      if (rk === 'library_pdf' || rk === 'library_epub' || rk === 'library') {
        if (a.type === 'library_book' && bpNorm && normPath(a.bookPath) === bpNorm) {
          if (Number(pageNumber) > 0 && a.pageNumber > 0) return a.pageNumber === Number(pageNumber);
          if (Number(chapterIndex) >= 0 && a.chapterIndex >= 0) return a.chapterIndex === Number(chapterIndex);
          return true;
        }
        if (a.type === 'word' && (a.resourceKind === 'library_pdf' || a.resourceKind === 'library_epub') && bpNorm && normPath(a.bookPath || a.modulePath) === bpNorm) {
          return true;
        }
      }
      return false;
    });
  });
}

// ============================================================================
// 4. EDIÇÕES ISOLADAS DO TEXTO NA RÉPLICA DA EXEGESE (NUNCA ALTERA ORIGINAIS)
// ============================================================================

export async function getReplicaTextEdit(targetKey) {
  const key = String(targetKey || '').trim();
  if (!key) return null;
  const db = await openDb();
  if (!db) {
    return readFallback().edits.find((e) => e.targetKey === key) || null;
  }
  return idbGetOne(db, 'edits', key).catch(() => null);
}

export async function getReplicaEditsByTargetKeys(targetKeys = []) {
  const keys = Array.from(new Set((Array.isArray(targetKeys) ? targetKeys : []).filter(Boolean)));
  const map = new Map();
  if (!keys.length) return map;

  const db = await openDb();
  if (!db) {
    const keySet = new Set(keys);
    for (const e of readFallback().edits) {
      if (keySet.has(e.targetKey)) map.set(e.targetKey, e);
    }
    return map;
  }

  await Promise.all(keys.map(async (k) => {
    const row = await idbGetOne(db, 'edits', k).catch(() => null);
    if (row) map.set(k, row);
  }));
  return map;
}

export async function saveReplicaTextEdit({
  targetKey = '',
  resourceKind = 'bible',
  modulePath = '',
  label = '',
  customText = ''
} = {}) {
  const key = String(targetKey || '').trim();
  if (!key) throw new Error('Alvo inválido para edição na réplica.');

  const clean = String(customText || '').trim();
  if (!clean) {
    await deleteReplicaTextEdit(key);
    return null;
  }

  const record = {
    targetKey: key,
    resourceKind: String(resourceKind || 'bible'),
    modulePath: String(modulePath || ''),
    label: String(label || ''),
    customText: clean,
    updatedAt: Date.now()
  };

  const db = await openDb();
  if (!db) {
    const fb = readFallback();
    const idx = fb.edits.findIndex((e) => e.targetKey === key);
    if (idx >= 0) fb.edits[idx] = record;
    else fb.edits.push(record);
    writeFallback();
  } else {
    await idbPut(db, 'edits', record);
  }

  notifyChanged({ kind: 'edits', targetKey: key });
  return record;
}

export async function deleteReplicaTextEdit(targetKey) {
  const key = String(targetKey || '').trim();
  if (!key) return false;
  const db = await openDb();
  if (!db) {
    const fb = readFallback();
    fb.edits = fb.edits.filter((e) => e.targetKey !== key);
    writeFallback();
  } else {
    await idbDelete(db, 'edits', key);
  }
  notifyChanged({ kind: 'edits', targetKey: key, deleted: true });
  return true;
}

// ============================================================================
// 5. EXPORTAÇÃO / IMPORTAÇÃO JSON (PARA BACKUP LOCAL E GOOGLE DRIVE)
// ============================================================================

export async function exportExegesisAnnotationsSnapshot() {
  const db = await openDb();
  let marks = [];
  let notes = [];
  let presets = [];
  let edits = [];

  if (!db) {
    const fb = readFallback();
    marks = fb.marks.slice();
    notes = fb.notes.slice();
    presets = fb.presets.slice();
    edits = fb.edits.slice();
  } else {
    [marks, notes, presets, edits] = await Promise.all([
      idbGetAll(db, 'marks').catch(() => []),
      idbGetAll(db, 'notes').catch(() => []),
      idbGetAll(db, 'presets').catch(() => []),
      idbGetAll(db, 'edits').catch(() => [])
    ]);
  }

  return {
    schema: 'estudo_biblico_exegesis_annotations_v1',
    exportedAt: Date.now(),
    marks,
    notes,
    presets,
    edits
  };
}

export async function importExegesisAnnotationsSnapshot(snapshot, { merge = true } = {}) {
  if (!snapshot || typeof snapshot !== 'object') {
    throw new Error('Arquivo de anotações do Estudo inválido.');
  }

  const marks = Array.isArray(snapshot.marks) ? snapshot.marks : [];
  const notes = Array.isArray(snapshot.notes) ? snapshot.notes : [];
  const presets = Array.isArray(snapshot.presets) ? snapshot.presets : [];
  const edits = Array.isArray(snapshot.edits) ? snapshot.edits : [];

  const db = await openDb();
  if (!db) {
    const fb = readFallback();
    if (!merge) {
      fb.marks = [];
      fb.notes = [];
      fb.presets = [];
      fb.edits = [];
    }
    const upsertByKey = (arr, item, keyField) => {
      const idx = arr.findIndex((x) => x[keyField] === item[keyField]);
      if (idx >= 0) arr[idx] = item;
      else arr.push(item);
    };
    marks.forEach((m) => m && m.id && upsertByKey(fb.marks, m, 'id'));
    notes.forEach((n) => n && n.id && upsertByKey(fb.notes, n, 'id'));
    presets.forEach((p) => p && p.id && !p.builtIn && upsertByKey(fb.presets, p, 'id'));
    edits.forEach((e) => e && e.targetKey && upsertByKey(fb.edits, e, 'targetKey'));
    writeFallback();
  } else {
    // Uma única transação atômica: ou importa tudo, ou nada — nunca
    // deixa metade importada (e, sem merge, nunca apaga sem repor).
    await new Promise((resolve, reject) => {
      const tx = db.transaction(['marks', 'notes', 'presets', 'edits'], 'readwrite');
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Importação cancelada.'));
      if (!merge) {
        for (const storeName of ['marks', 'notes', 'presets', 'edits']) {
          tx.objectStore(storeName).clear();
        }
      }
      for (const m of marks) if (m && m.id) tx.objectStore('marks').put(m);
      for (const n of notes) if (n && n.id) tx.objectStore('notes').put(n);
      for (const p of presets) if (p && p.id && !p.builtIn) tx.objectStore('presets').put(p);
      for (const e of edits) if (e && e.targetKey) tx.objectStore('edits').put(e);
    });
  }

  notifyChanged({ kind: 'import' });
  return {
    marksCount: marks.length,
    notesCount: notes.length,
    presetsCount: presets.length,
    editsCount: edits.length
  };
}

// FIM exegesis-annotations-store.js

/**
 * Armazenamento local das ações de estudo do Leitor Bíblico:
 * 1. Edição local reversível de texto por (módulo + livro + capítulo + versículo),
 *    preservando 100% intactos os arquivos originais .bbl.mybible (somente leitura).
 * 2. Repositório estruturado de Estudos (`estudo_biblico_studies_v1`), com seções
 *    ordenáveis pronto para ser consumido pela futura área de Estudos.
 * 3. Integração direta com o banco de notas do usuário (`exegesis-annotations-store.js`)
 *    e controle persistente de "nota aberta" para envio imediato de versículos.
 */

import {
  listAllExegesisNotes,
  getExegesisNoteById,
  saveExegesisNote,
  getNotesForBibleChapter,
  onExegesisAnnotationsChanged
} from './exegesis-annotations-store.js';

const VERSE_EDITS_KEY = 'estudo_biblico_reader_verse_edits_v1';
const STUDIES_KEY = 'estudo_biblico_studies_v1';
const OPEN_NOTE_KEY = 'estudo_biblico_active_open_note_v1';

const listeners = new Set();

function genId(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function normModulePath(p) {
  let s = String(p || '').trim();
  if (s.startsWith('/storage/emulated/0/')) {
    s = `/sdcard/${s.slice('/storage/emulated/0/'.length)}`;
  }
  return s.toLowerCase();
}

function readJsonStorage(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed !== null && parsed !== undefined ? parsed : fallback;
  } catch (err) {
    return fallback;
  }
}

function writeJsonStorage(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    // Ignora falha de cota no localStorage
  }
}

function notifyUserDataChanged(detail = {}) {
  for (const fn of listeners) {
    try { fn(detail); } catch (err) { /* noop */ }
  }
}

export function onVerseUserDataChanged(listener) {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// ============================================================================
// 1. EDIÇÃO LOCAL REVERSÍVEL DE TEXTO DO VERSÍCULO
// ============================================================================

export function buildVerseEditKey(modulePath, book, chapter, verse) {
  return `${normModulePath(modulePath)}|${Number(book) || 0}|${Number(chapter) || 0}|${Number(verse) || 0}`;
}

function loadEditsMap() {
  const raw = readJsonStorage(VERSE_EDITS_KEY, {});
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
}

export function getVerseTextEdit(modulePath, book, chapter, verse) {
  const key = buildVerseEditKey(modulePath, book, chapter, verse);
  const map = loadEditsMap();
  const rec = map[key];
  if (!rec || typeof rec !== 'object' || !String(rec.text || '').trim()) return null;
  return { ...rec };
}

export function getChapterVerseEdits(modulePath, book, chapter) {
  const prefix = `${normModulePath(modulePath)}|${Number(book) || 0}|${Number(chapter) || 0}|`;
  const map = loadEditsMap();
  const out = new Map();

  for (const [k, rec] of Object.entries(map)) {
    if (!k.startsWith(prefix)) continue;
    if (!rec || typeof rec !== 'object' || !String(rec.text || '').trim()) continue;
    const vNum = Number(k.slice(prefix.length)) || 0;
    if (vNum > 0) {
      out.set(vNum, { ...rec });
    }
  }
  return out;
}

export function saveVerseTextEdit(modulePath, book, chapter, verse, text) {
  const key = buildVerseEditKey(modulePath, book, chapter, verse);
  const clean = String(text || '').trim();
  const map = loadEditsMap();

  if (!clean) {
    delete map[key];
    writeJsonStorage(VERSE_EDITS_KEY, map);
    notifyUserDataChanged({ kind: 'edit', key, deleted: true });
    return null;
  }

  const rec = {
    text: clean,
    book: Number(book) || 0,
    chapter: Number(chapter) || 0,
    verse: Number(verse) || 0,
    updatedAt: Date.now()
  };
  map[key] = rec;
  writeJsonStorage(VERSE_EDITS_KEY, map);
  notifyUserDataChanged({ kind: 'edit', key, record: rec });
  return rec;
}

export function clearVerseTextEdit(modulePath, book, chapter, verse) {
  const key = buildVerseEditKey(modulePath, book, chapter, verse);
  const map = loadEditsMap();
  if (!Object.prototype.hasOwnProperty.call(map, key)) return false;
  delete map[key];
  writeJsonStorage(VERSE_EDITS_KEY, map);
  notifyUserDataChanged({ kind: 'edit', key, deleted: true });
  return true;
}

// ============================================================================
// 2. REPOSITÓRIO DE ESTUDOS (PREPARADO PARA A FUTURA ÁREA DE ESTUDOS)
// ============================================================================

function loadStudiesArray() {
  const raw = readJsonStorage(STUDIES_KEY, []);
  return Array.isArray(raw) ? raw : [];
}

function saveStudiesArray(list) {
  writeJsonStorage(STUDIES_KEY, Array.isArray(list) ? list : []);
}

export function listStudies() {
  return loadStudiesArray()
    .slice()
    .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
}

export function getStudyById(studyId) {
  const id = String(studyId || '').trim();
  if (!id) return null;
  return loadStudiesArray().find((s) => s && s.id === id) || null;
}

export function deleteStudy(studyId) {
  const id = String(studyId || '').trim();
  if (!id) return false;
  const all = loadStudiesArray();
  const next = all.filter((s) => !s || s.id !== id);
  if (next.length === all.length) return false;
  saveStudiesArray(next);
  notifyUserDataChanged({ kind: 'studies', studyId: id, deleted: true });
  return true;
}

export function createStudy({
  title = '',
  description = '',
  sectionTitles = ['Introdução', 'Desenvolvimento', 'Conclusão']
} = {}) {
  const cleanTitle = String(title || '').trim() || 'Novo Estudo Bíblico';
  const secList = (Array.isArray(sectionTitles) && sectionTitles.length ? sectionTitles : ['Geral'])
    .map((name) => String(name || '').trim())
    .filter(Boolean)
    .map((name) => ({
      id: genId('sec'),
      title: name,
      items: []
    }));

  if (!secList.length) {
    secList.push({ id: genId('sec'), title: 'Geral', items: [] });
  }

  const now = Date.now();
  const study = {
    id: genId('std'),
    title: cleanTitle,
    description: String(description || '').trim(),
    sections: secList,
    createdAt: now,
    updatedAt: now
  };

  const all = loadStudiesArray();
  all.unshift(study);
  saveStudiesArray(all);
  notifyUserDataChanged({ kind: 'studies', studyId: study.id });
  return study;
}

export function addSectionToStudy(studyId, sectionTitle) {
  const cleanName = String(sectionTitle || '').trim();
  if (!cleanName) return null;

  const all = loadStudiesArray();
  const study = all.find((s) => s && s.id === studyId);
  if (!study) return null;

  if (!Array.isArray(study.sections)) study.sections = [];
  const sec = { id: genId('sec'), title: cleanName, items: [] };
  study.sections.push(sec);
  study.updatedAt = Date.now();
  saveStudiesArray(all);
  notifyUserDataChanged({ kind: 'studies', studyId: study.id });
  return sec;
}

export function addVerseToStudy({
  studyId = '',
  sectionId = '',
  placement = 'end', // 'start' | 'end'
  book = 1,
  chapter = 1,
  verse = 1,
  refLabel = '',
  bibleLabel = '',
  text = '',
  comment = ''
} = {}) {
  const all = loadStudiesArray();
  const study = all.find((s) => s && s.id === studyId);
  if (!study) throw new Error('Estudo não encontrado.');

  if (!Array.isArray(study.sections) || !study.sections.length) {
    study.sections = [{ id: genId('sec'), title: 'Geral', items: [] }];
  }

  const targetSec = study.sections.find((sec) => sec.id === sectionId) || study.sections[0];
  if (!Array.isArray(targetSec.items)) targetSec.items = [];

  const item = {
    id: genId('sit'),
    book: Number(book) || 1,
    chapter: Number(chapter) || 1,
    verse: Number(verse) || 1,
    refLabel: String(refLabel || '').trim(),
    bibleLabel: String(bibleLabel || '').trim(),
    text: String(text || '').trim(),
    comment: String(comment || '').trim(),
    addedAt: Date.now()
  };

  if (placement === 'start') {
    targetSec.items.unshift(item);
  } else {
    targetSec.items.push(item);
  }

  study.updatedAt = Date.now();
  saveStudiesArray(all);
  notifyUserDataChanged({ kind: 'studies', studyId: study.id, sectionId: targetSec.id });
  return { study, section: targetSec, item };
}

// ============================================================================
// 3. NOTAS DO USUÁRIO E CONTROLE DE "NOTA ABERTA"
// ============================================================================

export function getOpenNoteId() {
  try {
    return String(window.localStorage.getItem(OPEN_NOTE_KEY) || '').trim();
  } catch (err) {
    return '';
  }
}

export function setOpenNoteId(noteId) {
  const clean = String(noteId || '').trim();
  try {
    if (clean) window.localStorage.setItem(OPEN_NOTE_KEY, clean);
    else window.localStorage.removeItem(OPEN_NOTE_KEY);
  } catch (err) {
    // ignora
  }
  notifyUserDataChanged({ kind: 'open_note', noteId: clean });
}

export function clearOpenNoteId() {
  setOpenNoteId('');
}

export async function getActiveOpenNote() {
  const id = getOpenNoteId();
  if (!id) return null;
  const note = await getExegesisNoteById(id).catch(() => null);
  if (!note) {
    clearOpenNoteId();
    return null;
  }
  return note;
}

function buildVerseQuoteLine({ refLabel = '', bibleLabel = '', text = '', comment = '' } = {}) {
  const header = bibleLabel ? `${refLabel} (${bibleLabel})` : refLabel;
  const parts = [];
  if (header && text) parts.push(`${header} — "${text}"`);
  else if (header) parts.push(header);
  else if (text) parts.push(text);
  if (comment) parts.push(comment);
  return parts.join('\n');
}

export async function appendVerseToExistingNote(noteId, {
  book = 1,
  chapter = 1,
  verse = 1,
  refLabel = '',
  bibleLabel = '',
  text = '',
  comment = '',
  keepOpen = false
} = {}) {
  const existing = await getExegesisNoteById(noteId);
  if (!existing) throw new Error('Nota não encontrada.');

  const quoteBlock = buildVerseQuoteLine({ refLabel, bibleLabel, text, comment });
  const prevBody = String(existing.body || '').trim();
  const nextBody = prevBody ? `${prevBody}\n\n${quoteBlock}` : quoteBlock;

  const anchors = Array.isArray(existing.anchors) ? existing.anchors.slice() : [];
  const hasSameVerse = anchors.some(
    (a) => a && a.type === 'verse' && a.book === Number(book) && a.chapter === Number(chapter) && a.verse === Number(verse)
  );
  if (!hasSameVerse) {
    anchors.push({
      type: 'verse',
      resourceKind: 'bible',
      book: Number(book) || 1,
      chapter: Number(chapter) || 1,
      verse: Number(verse) || 1,
      label: String(refLabel || '').trim(),
      quote: String(text || '').slice(0, 320)
    });
  }

  const saved = await saveExegesisNote({
    ...existing,
    body: nextBody,
    anchors
  });

  if (keepOpen) {
    setOpenNoteId(saved.id);
  }
  notifyUserDataChanged({ kind: 'notes', noteId: saved.id });
  return saved;
}

export async function createNoteWithVerse({
  title = '',
  comment = '',
  book = 1,
  chapter = 1,
  verse = 1,
  verseEnd = 0,
  refLabel = '',
  bibleLabel = '',
  text = '',
  createdAt = 0,
  keepOpen = true
} = {}) {
  const vStart = Math.max(1, Number(verse) || 1);
  const vEnd = Math.max(vStart, Number(verseEnd) || vStart);
  const isRange = vEnd > vStart;
  const rangeLabel = isRange
    ? `${String(refLabel || '').trim()}-${vEnd}`.replace(/^-/, '')
    : String(refLabel || '').trim();
  const cleanTitle = String(title || '').trim() || `Nota — ${rangeLabel || 'Bíblia'}`;
  const body = buildVerseQuoteLine({ refLabel: rangeLabel, bibleLabel, text, comment });

  const saved = await saveExegesisNote({
    title: cleanTitle,
    body,
    tags: [],
    createdAt: Number(createdAt) > 0 ? Number(createdAt) : undefined,
    anchors: [
      {
        type: isRange ? 'verse_range' : 'verse',
        resourceKind: 'bible',
        book: Number(book) || 1,
        chapter: Number(chapter) || 1,
        verse: vStart,
        verseEnd: isRange ? vEnd : 0,
        label: rangeLabel,
        quote: String(text || '').slice(0, 320)
      }
    ]
  });

  if (keepOpen) {
    setOpenNoteId(saved.id);
  }
  notifyUserDataChanged({ kind: 'notes', noteId: saved.id });
  return saved;
}

export {
  listAllExegesisNotes,
  getExegesisNoteById,
  saveExegesisNote,
  getNotesForBibleChapter,
  onExegesisAnnotationsChanged
};

// FIM verse-user-data.js

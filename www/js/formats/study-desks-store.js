/**
 * Mesas de Estudo salvas (Fase 3, lote F3-10, 19/12/2026): trocar de
 * projeto em 1 toque. Cada mesa guarda uma fotografia da sessão —
 * área ativa, passagem e módulos, aplicação do Estudo (nota/estudo
 * abertos), aba do Estúdio Visual, livro/página da Biblioteca, tela
 * dividida (proporção, lados trocados, cadeado) e abas abertas —
 * em localStorage próprio (gobible_study_desks_v1), incluído no
 * backup consolidado. Abrir uma mesa nunca fecha tarefa fixa em
 * segundo plano (OCR, Tradutor, Criador MySword): só restaura áreas
 * e navegação (app-tabs-bridge.js).
 */

const STORAGE_KEY = 'gobible_study_desks_v1';

function readRaw() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return [];
  }
}

function writeRaw(list) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    return true;
  } catch (err) {
    return false;
  }
}

const str = (v) => String(v || '');
const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

/** Normaliza a fotografia de uma mesa (descarta o inválido). */
export function normalizeDeskSnapshot(snapshot) {
  const s = snapshot && typeof snapshot === 'object' ? snapshot : {};
  const bible = s.bible && typeof s.bible === 'object' ? s.bible : {};
  const commentary = s.commentary && typeof s.commentary === 'object' ? s.commentary : {};
  const dictionary = s.dictionary && typeof s.dictionary === 'object' ? s.dictionary : {};
  const exegesis = s.exegesis && typeof s.exegesis === 'object' ? s.exegesis : {};
  const visualStudio = s.visualStudio && typeof s.visualStudio === 'object' ? s.visualStudio : {};
  const library = s.library && typeof s.library === 'object' ? s.library : {};
  const split = s.split && typeof s.split === 'object' ? s.split : {};
  return {
    activeWorkspace: str(s.activeWorkspace) || 'bible',
    activeWorkspaceLabel: str(s.activeWorkspaceLabel),
    bible: {
      path: str(bible.path), label: str(bible.label),
      book: num(bible.book, 1) || 1,
      chapter: num(bible.chapter, 1) || 1,
      verse: num(bible.verse, 1) || 1,
      refLabel: str(bible.refLabel)
    },
    commentary: { path: str(commentary.path), label: str(commentary.label) },
    dictionary: {
      path: str(dictionary.path), label: str(dictionary.label),
      term: str(dictionary.term)
    },
    exegesis: {
      activeResource: str(exegesis.activeResource),
      activeResourceLabel: str(exegesis.activeResourceLabel),
      book: num(exegesis.book), chapter: num(exegesis.chapter),
      verse: num(exegesis.verse),
      activeNoteId: str(exegesis.activeNoteId),
      activeStudyId: str(exegesis.activeStudyId),
      activeStudyTitle: str(exegesis.activeStudyTitle)
    },
    visualStudio: {
      activeTab: str(visualStudio.activeTab),
      activeTabLabel: str(visualStudio.activeTabLabel)
    },
    library: {
      bookPath: str(library.bookPath),
      bookTitle: str(library.bookTitle),
      pageOrChapter: num(library.pageOrChapter),
      openBook: library.openBook && typeof library.openBook === 'object'
        ? library.openBook : null
    },
    split: {
      active: Boolean(split.active),
      swapped: Boolean(split.swapped),
      ratio: Math.max(0.25, Math.min(0.75, num(split.ratio, 0.5) || 0.5)),
      syncLocked: Boolean(split.syncLocked)
    },
    openTabIds: (Array.isArray(s.openTabIds) ? s.openTabIds : [])
      .map(str).filter(Boolean).slice(0, 40)
  };
}

export function normalizeStudyDesk(desk) {
  if (!desk || typeof desk !== 'object' || !desk.id) return null;
  return {
    id: str(desk.id),
    name: str(desk.name).trim() || 'Mesa sem nome',
    createdAt: num(desk.createdAt),
    updatedAt: num(desk.updatedAt),
    snapshot: normalizeDeskSnapshot(desk.snapshot)
  };
}

export function listStudyDesks() {
  return readRaw()
    .map(normalizeStudyDesk)
    .filter(Boolean)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

function persist(list) {
  if (!writeRaw(list)) {
    throw new Error('Não foi possível salvar a mesa neste aparelho (armazenamento cheio?).');
  }
  return listStudyDesks();
}

export function createStudyDesk(name, snapshot) {
  const cleanName = str(name).trim();
  if (!cleanName) throw new Error('Dê um nome para a mesa (ex.: Sermão de domingo).');
  const now = Date.now();
  const desk = normalizeStudyDesk({
    id: `desk_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    name: cleanName,
    createdAt: now,
    updatedAt: now,
    snapshot
  });
  persist([desk, ...listStudyDesks()]);
  return desk;
}

/** Atualiza a fotografia da mesa com o estado atual (nome fica). */
export function updateStudyDeskSnapshot(id, snapshot) {
  const list = listStudyDesks();
  const desk = list.find((d) => d.id === id);
  if (!desk) throw new Error('Mesa não encontrada.');
  desk.snapshot = normalizeDeskSnapshot(snapshot);
  desk.updatedAt = Date.now();
  persist(list);
  return desk;
}

export function renameStudyDesk(id, name) {
  const cleanName = str(name).trim();
  if (!cleanName) throw new Error('Dê um nome para a mesa.');
  const list = listStudyDesks();
  const desk = list.find((d) => d.id === id);
  if (!desk) throw new Error('Mesa não encontrada.');
  desk.name = cleanName;
  desk.updatedAt = Date.now();
  persist(list);
  return desk;
}

/** Exclui só a mesa (a fotografia) — nada do estudo é apagado. */
export function deleteStudyDesk(id) {
  persist(listStudyDesks().filter((d) => d.id !== id));
  return true;
}

/** Resumo em linhas do que a mesa guarda (prévia e cartão). */
export function summarizeDeskSnapshot(snapshot) {
  const s = normalizeDeskSnapshot(snapshot);
  const lines = [];
  const area = s.activeWorkspaceLabel || s.activeWorkspace;
  const ref = s.bible.refLabel
    || `livro ${s.bible.book}, capítulo ${s.bible.chapter}, versículo ${s.bible.verse}`;
  lines.push(`Tela ativa: ${area} · ${ref}${s.bible.label ? ` · Bíblia: ${s.bible.label}` : ''}`);
  if (s.exegesis.activeResourceLabel || s.exegesis.activeResource) {
    lines.push(`Estudo: ${s.exegesis.activeResourceLabel || s.exegesis.activeResource}`
      + (s.exegesis.activeStudyTitle ? ` · "${s.exegesis.activeStudyTitle}"` : ''));
  }
  if (s.visualStudio.activeTabLabel || s.visualStudio.activeTab) {
    lines.push(`Estúdio Visual: ${s.visualStudio.activeTabLabel || s.visualStudio.activeTab}`);
  }
  if (s.commentary.label) lines.push(`Comentário: ${s.commentary.label}`);
  if (s.dictionary.term) lines.push(`Dicionário: ${s.dictionary.term}`);
  if (s.library.bookTitle || s.library.bookPath) {
    lines.push(`Livro na Biblioteca: "${s.library.bookTitle || s.library.bookPath}"`
      + (s.library.pageOrChapter ? ` (pág./cap. ${s.library.pageOrChapter})` : ''));
  }
  lines.push(s.split.active
    ? `Tela dividida: ligada (${Math.round(s.split.ratio * 100)}% / ${Math.round((1 - s.split.ratio) * 100)}%${s.split.syncLocked ? ', passagem sincronizada' : ''})`
    : 'Tela dividida: desligada');
  if (s.openTabIds.length) lines.push(`Abas abertas: ${s.openTabIds.length}`);
  return lines;
}

/** Snapshot para o backup consolidado (Dados & Offline). */
export function exportDesksSnapshot() {
  const desks = listStudyDesks();
  return { schema: 'gobible_study_desks_v1', count: desks.length, desks };
}

export function importDesksSnapshot(snapshot) {
  const desks = snapshot && Array.isArray(snapshot.desks) ? snapshot.desks : [];
  const current = listStudyDesks();
  const byId = new Map(current.map((d) => [d.id, d]));
  let restored = 0;
  for (const raw of desks) {
    const desk = normalizeStudyDesk(raw);
    if (!desk) continue;
    const existing = byId.get(desk.id);
    if (existing && (existing.updatedAt || 0) >= (desk.updatedAt || 0)) continue;
    byId.set(desk.id, desk);
    restored += 1;
  }
  if (restored) writeRaw(Array.from(byId.values()));
  return { restored };
}

/** Autoteste: normalização e resumo íntegros. */
export function studyDesksSelfTest() {
  const snapshot = normalizeDeskSnapshot({
    activeWorkspace: 'exegesis',
    bible: { book: 45, chapter: 8, verse: 1, refLabel: 'Romanos 8:1' },
    split: { active: true, ratio: 9, syncLocked: true },
    openTabIds: ['ws:bible', 'ws:exegesis']
  });
  if (snapshot.split.ratio !== 0.75 || snapshot.openTabIds.length !== 2) {
    throw new Error('Mesas de Estudo: normalização falhou no autoteste.');
  }
  const lines = summarizeDeskSnapshot(snapshot);
  if (!lines.some((l) => l.includes('Romanos 8:1'))
    || !lines.some((l) => l.includes('sincronizada'))) {
    throw new Error('Mesas de Estudo: resumo falhou no autoteste.');
  }
  return true;
}

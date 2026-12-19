/**
 * Serviço da Harmonia do AT (Fase 3, lote F3-1, 19/12/2026):
 * lê os versículos reais de cada coluna do relato na Bíblia de
 * comparação escolhida pelo usuário (nunca versão fixa, nenhum
 * texto bíblico embutido) e calcula a comparação lexical entre
 * as duas primeiras colunas.
 *
 * Entrada: relato do catálogo + caminho da Bíblia escolhida.
 * Saída: { columns: [{ refLabel, book, chapter, verse, verses:
 *   [{ chapter, verse, text }], text, truncated }], diff }
 * Erro: coluna sem texto na versão escolhida volta com
 * verses vazios (a tela declara); nunca exceção crua.
 */
import {
  OT_HARMONY_CATALOG, OT_HARMONY_GROUPS
} from '../domain/ot-harmony-catalog.js';
import { compareHarmonyTexts } from '../domain/ot-harmony-diff.js';
import { readChapterPlainVerses } from '../ui/comparison-version-picker.js';

const MAX_VERSES_PER_COLUMN = 240;

async function loadColumn(column, biblePath) {
  const verses = [];
  let truncated = false;
  for (const [chapter, startVerse, endVerse] of column.ranges) {
    const chapterMap = await readChapterPlainVerses(
      biblePath, column.book, chapter).catch(() => new Map());
    for (let verse = startVerse; verse <= endVerse; verse += 1) {
      const text = chapterMap.get(verse) || '';
      if (!text) continue;
      if (verses.length >= MAX_VERSES_PER_COLUMN) { truncated = true; break; }
      verses.push({ chapter, verse, text });
    }
    if (truncated) break;
  }
  return {
    refLabel: column.refLabel,
    book: column.book,
    chapter: column.chapter,
    verse: column.startVerse,
    verses,
    text: verses.map((v) => v.text).join(' '),
    truncated
  };
}

/** Carrega um relato completo na versão escolhida + diff lexical. */
export async function loadOtHarmonyEntry(entry, biblePath) {
  const columns = await Promise.all(
    (entry && entry.columns ? entry.columns : [])
      .map((column) => loadColumn(column, biblePath)));
  const diff = columns.length >= 2
    ? compareHarmonyTexts(columns[0].text, columns[1].text)
    : null;
  return { entry, columns, diff };
}

/**
 * Autoteste do catálogo e do diff (preflight): ids únicos,
 * grupos conhecidos, trechos sãos e comparação coerente.
 * Lança Error em pt-BR se algo estiver fora do contrato.
 */
export function otHarmonySelfTest() {
  const groupIds = new Set(OT_HARMONY_GROUPS.map((g) => g.id));
  const ids = new Set();
  for (const e of OT_HARMONY_CATALOG) {
    if (!e.id || ids.has(e.id)) {
      throw new Error(`Harmonia do AT: relato com id repetido ou vazio (${e.id || 'sem id'}).`);
    }
    ids.add(e.id);
    if (!groupIds.has(e.group)) {
      throw new Error(`Harmonia do AT: grupo desconhecido em ${e.id}.`);
    }
    if (!Array.isArray(e.columns) || e.columns.length < 2) {
      throw new Error(`Harmonia do AT: relato ${e.id} sem duas colunas.`);
    }
    for (const column of e.columns) {
      if (!(column.book >= 1 && column.book <= 39)) {
        throw new Error(`Harmonia do AT: livro fora do AT em ${e.id}.`);
      }
      for (const [chapter, startVerse, endVerse] of column.ranges) {
        if (!(chapter >= 1 && startVerse >= 1 && endVerse >= startVerse)) {
          throw new Error(`Harmonia do AT: trecho inválido em ${e.id}.`);
        }
      }
    }
  }
  const sample = compareHarmonyTexts(
    'Davi levou a arca para Jerusalém', 'Davi levou a arca com levitas');
  if (!sample.shared.length || sample.overlapPercent <= 0) {
    throw new Error('Harmonia do AT: comparação lexical não reconheceu termos comuns.');
  }
  return { entries: OT_HARMONY_CATALOG.length };
}

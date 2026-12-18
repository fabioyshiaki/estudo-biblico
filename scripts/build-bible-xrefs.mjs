// Leveza (18/12/2026): dado de recurso vira modulo de Aplicacoes (.ebapp)
// no tablet, nao embutido no APK. Este script so gera dados quando chamado
// de proposito para montar o modulo: EBAPP_MODULES=1 node scripts/build-bible-xrefs.mjs
if (process.env.EBAPP_MODULES !== '1') {
  console.log('[leveza] Geracao embutida desativada; use EBAPP_MODULES=1 para gerar o modulo .ebapp.');
  process.exit(0);
}

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const PRIMARY_ZIP_URL = 'https://a.openbible.info/data/cross-references.zip';
const OUT_DIR = path.resolve(process.cwd(), 'www/data/xrefs');
const MANIFEST_FILE = path.join(OUT_DIR, 'manifest.json');

const MAX_REFS_PER_VERSE = 35;
const MAX_ZERO_VOTE_FALLBACK = 8;

const BOOK_NUM_MAP = {
  gen: 1, genesis: 1,
  exod: 2, exo: 2, exodus: 2,
  lev: 3, leviticus: 3,
  num: 4, numbers: 4,
  deut: 5, deu: 5, deuteronomy: 5,
  josh: 6, jos: 6, joshua: 6,
  judg: 7, jdg: 7, judges: 7,
  ruth: 8, rut: 8,
  '1sam': 9, '1sa': 9, '1samuel': 9,
  '2sam': 10, '2sa': 10, '2samuel': 10,
  '1kgs': 11, '1ki': 11, '1kings': 11,
  '2kgs': 12, '2ki': 12, '2kings': 12,
  '1chr': 13, '1ch': 13, '1chronicles': 13,
  '2chr': 14, '2ch': 14, '2chronicles': 14,
  ezra: 15, ezr: 15,
  neh: 16, nehemiah: 16,
  esth: 17, est: 17, esther: 17,
  job: 18,
  ps: 19, psa: 19, psalm: 19, psalms: 19,
  prov: 20, pro: 20, proverbs: 20,
  eccl: 21, ecc: 21, ecclesiastes: 21,
  song: 22, sng: 22, songofsolomon: 22, songofsongs: 22,
  isa: 23, isaiah: 23,
  jer: 24, jeremiah: 24,
  lam: 25, lamentations: 25,
  ezek: 26, ezk: 26, ezekiel: 26,
  dan: 27, daniel: 27,
  hos: 28, hosea: 28,
  joel: 29, jol: 29,
  amos: 30, amo: 30,
  obad: 31, oba: 31, obadiah: 31,
  jonah: 32, jon: 32,
  mic: 33, micah: 33,
  nah: 34, nam: 34, nahum: 34,
  hab: 35, habakkuk: 35,
  zeph: 36, zep: 36, zephaniah: 36,
  hag: 37, haggai: 37,
  zech: 38, zec: 38, zechariah: 38,
  mal: 39, malachi: 39,
  matt: 40, mat: 40, matthew: 40,
  mark: 41, mrk: 41,
  luke: 42, luk: 42,
  john: 43, jhn: 43,
  acts: 44, act: 44,
  rom: 45, romans: 45,
  '1cor': 46, '1co': 46, '1corinthians': 46,
  '2cor': 47, '2co': 47, '2corinthians': 47,
  gal: 48, galatians: 48,
  eph: 49, ephesians: 49,
  phil: 50, php: 50, philippians: 50,
  col: 51, colossians: 51,
  '1thess': 52, '1th': 52, '1thessalonians': 52,
  '2thess': 53, '2th': 53, '2thessalonians': 53,
  '1tim': 54, '1ti': 54, '1timothy': 54,
  '2tim': 55, '2ti': 55, '2timothy': 55,
  titus: 56, tit: 56,
  phlm: 57, phm: 57, philemon: 57,
  heb: 58, hebrews: 58,
  jas: 59, jam: 59, james: 59,
  '1pet': 60, '1pe': 60, '1peter': 60,
  '2pet': 61, '2pe': 61, '2peter': 61,
  '1john': 62, '1jn': 62,
  '2john': 63, '2jn': 63,
  '3john': 64, '3jn': 64,
  jude: 65, jud: 65,
  rev: 66, revelation: 66
};

const SHORT_BOOK_ABBR = [
  '',
  'Gn', 'Êx', 'Lv', 'Nm', 'Dt', 'Js', 'Jz', 'Rt', '1Sm', '2Sm',
  '1Rs', '2Rs', '1Cr', '2Cr', 'Ed', 'Ne', 'Et', 'Jó', 'Sl', 'Pv',
  'Ec', 'Ct', 'Is', 'Jr', 'Lm', 'Ez', 'Dn', 'Os', 'Jl', 'Am',
  'Ob', 'Jn', 'Mq', 'Na', 'Hc', 'Sf', 'Ag', 'Zc', 'Ml',
  'Mt', 'Mc', 'Lc', 'Jo', 'At', 'Rm', '1Co', '2Co', 'Gl', 'Ef',
  'Fp', 'Cl', '1Ts', '2Ts', '1Tm', '2Tm', 'Tt', 'Fm', 'Hb', 'Tg',
  '1Pe', '2Pe', '1Jo', '2Jo', '3Jo', 'Jd', 'Ap'
];

function parseSingleOsis(token) {
  const clean = String(token || '').trim();
  const m = /^([1-3]?[A-Za-z]+)\.(\d{1,3})\.(\d{1,3})$/.exec(clean);
  if (!m) return null;
  const book = BOOK_NUM_MAP[m[1].toLowerCase()];
  const chapter = Number(m[2]);
  const verse = Number(m[3]);
  if (!book || !Number.isFinite(chapter) || chapter <= 0 || !Number.isFinite(verse) || verse <= 0) {
    return null;
  }
  return { book, chapter, verse };
}

function parseOsisTarget(rawTarget) {
  const clean = String(rawTarget || '').trim();
  if (!clean) return null;

  const dashIdx = clean.indexOf('-');
  if (dashIdx < 0) {
    const single = parseSingleOsis(clean);
    if (!single) return null;
    return {
      book: single.book,
      startChapter: single.chapter,
      startVerse: single.verse,
      endChapter: single.chapter,
      endVerse: single.verse
    };
  }

  const leftStr = clean.slice(0, dashIdx).trim();
  const rightStr = clean.slice(dashIdx + 1).trim();
  const start = parseSingleOsis(leftStr);
  if (!start) return null;

  const endFull = parseSingleOsis(rightStr);
  if (endFull) {
    if (endFull.book !== start.book) {
      return {
        book: start.book,
        startChapter: start.chapter,
        startVerse: start.verse,
        endChapter: start.chapter,
        endVerse: start.verse
      };
    }
    const validOrder =
      endFull.chapter > start.chapter ||
      (endFull.chapter === start.chapter && endFull.verse >= start.verse);
    return {
      book: start.book,
      startChapter: start.chapter,
      startVerse: start.verse,
      endChapter: validOrder ? endFull.chapter : start.chapter,
      endVerse: validOrder ? endFull.verse : start.verse
    };
  }

  // Fallback para intervalo curto (ex.: "John.1.1-3")
  if (/^\d{1,3}$/.test(rightStr)) {
    const endV = Number(rightStr);
    return {
      book: start.book,
      startChapter: start.chapter,
      startVerse: start.verse,
      endChapter: start.chapter,
      endVerse: endV >= start.verse ? endV : start.verse
    };
  }

  return {
    book: start.book,
    startChapter: start.chapter,
    startVerse: start.verse,
    endChapter: start.chapter,
    endVerse: start.verse
  };
}

function findDataTextFile(rootDir) {
  const queue = [rootDir];
  const found = [];

  while (queue.length) {
    const dir = queue.shift();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (err) {
      continue;
    }
    for (const ent of entries) {
      const fullPath = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        queue.push(fullPath);
      } else if (ent.isFile() && /\.(txt|tsv)$/i.test(ent.name)) {
        found.push(fullPath);
      }
    }
  }

  if (!found.length) return '';
  const preferred = found.find((p) => /cross[_-]?ref/i.test(path.basename(p)));
  return preferred || found[0];
}

async function downloadFile(url, destPath) {
  const resp = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(90000),
    headers: {
      'User-Agent': 'EstudoBiblicoApp-Builder/1.0'
    }
  });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} ao baixar ${url}`);
  }
  const buf = Buffer.from(await resp.arrayBuffer());
  if (buf.length < 1024) {
    throw new Error(`Arquivo baixado de ${url} é pequeno demais (${buf.length} bytes).`);
  }
  fs.writeFileSync(destPath, buf);
}

function writeFallbackAndExit(reason) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  if (fs.existsSync(MANIFEST_FILE)) {
    console.warn(`::warning::${reason} — mantendo ${OUT_DIR} existente.`);
    return;
  }
  const emptyManifest = {
    v: 1,
    source: 'fallback',
    totalBooks: 0,
    totalVerses: 0,
    totalLinks: 0
  };
  fs.writeFileSync(MANIFEST_FILE, JSON.stringify(emptyManifest), 'utf8');
  console.warn(`::warning::${reason} — gerado manifesto de fallback vazio em ${MANIFEST_FILE}.`);
}

function formatTuplePreview(tuple) {
  const b = tuple[0];
  const abbr = SHORT_BOOK_ABBR[b] || String(b);
  if (tuple.length === 4) {
    return `${abbr} ${tuple[1]}:${tuple[2]} (${tuple[3]})`;
  }
  if (tuple[1] === tuple[3]) {
    return `${abbr} ${tuple[1]}:${tuple[2]}–${tuple[4]} (${tuple[5]})`;
  }
  return `${abbr} ${tuple[1]}:${tuple[2]}–${tuple[3]}:${tuple[4]} (${tuple[5]})`;
}

async function buildDataset() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openbible-xrefs-'));
  const zipPath = path.join(tmpDir, 'cross-references.zip');
  const extractDir = path.join(tmpDir, 'extracted');

  try {
    console.log('[build-bible-xrefs] Baixando OpenBible.info Cross References...');
    await downloadFile(PRIMARY_ZIP_URL, zipPath);

    fs.mkdirSync(extractDir, { recursive: true });
    execFileSync('unzip', ['-o', '-q', zipPath, '-d', extractDir], {
      stdio: 'pipe',
      timeout: 60000
    });

    const txtFile = findDataTextFile(extractDir);
    if (!txtFile) {
      throw new Error('Nenhum arquivo .txt/.tsv encontrado dentro de cross-references.zip.');
    }

    console.log(`[build-bible-xrefs] Lendo ${path.basename(txtFile)}...`);
    const rawText = fs.readFileSync(txtFile, 'utf8');
    const lines = rawText.split(/\r?\n/);

    // Mapa por livro -> capítulo -> versículo -> Map<targetKey, entry>
    const byBook = new Map();
    let parsedLines = 0;
    let skippedNegative = 0;

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('From Verse')) {
        continue;
      }

      const cols = trimmed.split('\t');
      if (cols.length < 2) continue;

      const fromRef = parseSingleOsis(cols[0]);
      const toRef = parseOsisTarget(cols[1]);
      if (!fromRef || !toRef) continue;

      const rawVotes = cols.length >= 3 ? Number(cols[2]) : 0;
      const votes = Number.isFinite(rawVotes) ? Math.trunc(rawVotes) : 0;
      if (votes < 0) {
        skippedNegative++;
        continue;
      }

      // Ignora autorreferência exata
      if (
        toRef.book === fromRef.book &&
        toRef.startChapter === fromRef.chapter &&
        toRef.startVerse === fromRef.verse &&
        toRef.endChapter === fromRef.chapter &&
        toRef.endVerse === fromRef.verse
      ) {
        continue;
      }

      parsedLines++;

      let bookChapters = byBook.get(fromRef.book);
      if (!bookChapters) {
        bookChapters = new Map();
        byBook.set(fromRef.book, bookChapters);
      }

      let chapVerses = bookChapters.get(fromRef.chapter);
      if (!chapVerses) {
        chapVerses = new Map();
        bookChapters.set(fromRef.chapter, chapVerses);
      }

      let verseTargets = chapVerses.get(fromRef.verse);
      if (!verseTargets) {
        verseTargets = new Map();
        chapVerses.set(fromRef.verse, verseTargets);
      }

      const targetKey = `${toRef.book}:${toRef.startChapter}:${toRef.startVerse}:${toRef.endChapter}:${toRef.endVerse}`;
      const existing = verseTargets.get(targetKey);
      if (!existing || votes > existing.votes) {
        verseTargets.set(targetKey, { ...toRef, votes });
      }
    }

    fs.mkdirSync(OUT_DIR, { recursive: true });

    let totalBooks = 0;
    let totalVerses = 0;
    let totalLinks = 0;
    let totalBytes = 0;
    let maxBookBytes = 0;
    let maxBookName = '';
    let sampleGn11 = [];
    let sampleEx1320 = [];

    for (let bookNum = 1; bookNum <= 66; bookNum++) {
      const bookChapters = byBook.get(bookNum);
      const chaptersObj = {};

      if (bookChapters) {
        const sortedChaps = Array.from(bookChapters.keys()).sort((a, b) => a - b);
        for (const chapNum of sortedChaps) {
          const chapVerses = bookChapters.get(chapNum);
          const sortedVerses = Array.from(chapVerses.keys()).sort((a, b) => a - b);
          const versesObj = {};

          for (const verseNum of sortedVerses) {
            const allEntries = Array.from(chapVerses.get(verseNum).values());
            allEntries.sort((a, b) => {
              if (b.votes !== a.votes) return b.votes - a.votes;
              if (a.book !== b.book) return a.book - b.book;
              if (a.startChapter !== b.startChapter) return a.startChapter - b.startChapter;
              return a.startVerse - b.startVerse;
            });

            const positive = allEntries.filter((e) => e.votes >= 1);
            const zeroVote = allEntries.filter((e) => e.votes === 0);

            let chosen;
            if (positive.length >= MAX_ZERO_VOTE_FALLBACK) {
              chosen = positive.slice(0, MAX_REFS_PER_VERSE);
            } else if (positive.length > 0) {
              const padCount = Math.max(0, MAX_ZERO_VOTE_FALLBACK - positive.length);
              chosen = [...positive, ...zeroVote.slice(0, padCount)].slice(0, MAX_REFS_PER_VERSE);
            } else {
              chosen = zeroVote.slice(0, MAX_ZERO_VOTE_FALLBACK);
            }

            if (!chosen.length) continue;

            // Formato compacto: 4 itens para versículo único, 6 itens para intervalo
            const compactList = chosen.map((e) => {
              if (e.startChapter === e.endChapter && e.startVerse === e.endVerse) {
                return [e.book, e.startChapter, e.startVerse, e.votes];
              }
              return [e.book, e.startChapter, e.startVerse, e.endChapter, e.endVerse, e.votes];
            });

            versesObj[String(verseNum)] = compactList;
            totalVerses++;
            totalLinks += compactList.length;

            if (bookNum === 1 && chapNum === 1 && verseNum === 1) {
              sampleGn11 = compactList.slice(0, 5).map(formatTuplePreview);
            }
            if (bookNum === 2 && chapNum === 13 && verseNum === 20) {
              sampleEx1320 = compactList.slice(0, 5).map(formatTuplePreview);
            }
          }

          if (Object.keys(versesObj).length > 0) {
            chaptersObj[String(chapNum)] = versesObj;
          }
        }
      }

      if (Object.keys(chaptersObj).length > 0) {
        totalBooks++;
      }

      const bookPayload = { b: bookNum, c: chaptersObj };
      const jsonText = JSON.stringify(bookPayload);
      const bookFile = path.join(OUT_DIR, `${bookNum}.json`);
      fs.writeFileSync(bookFile, jsonText, 'utf8');

      const bytes = Buffer.byteLength(jsonText, 'utf8');
      totalBytes += bytes;
      if (bytes > maxBookBytes) {
        maxBookBytes = bytes;
        maxBookName = `${SHORT_BOOK_ABBR[bookNum] || bookNum} (${bookNum}.json)`;
      }
    }

    const manifest = {
      v: 1,
      source: 'OpenBible.info Cross References (CC BY 4.0)',
      totalBooks,
      totalVerses,
      totalLinks,
      maxRefsPerVerse: MAX_REFS_PER_VERSE
    };
    fs.writeFileSync(MANIFEST_FILE, JSON.stringify(manifest), 'utf8');

    const totalKb = (totalBytes / 1024).toFixed(1);
    const maxKb = (maxBookBytes / 1024).toFixed(1);

    console.log(
      `[build-bible-xrefs] Processadas ${parsedLines} linhas válidas (${skippedNegative} votos negativos ignorados).`
    );
    console.log(
      `[build-bible-xrefs] Gerados ${totalBooks} livros em ${OUT_DIR}: ${totalVerses} versículos, ${totalLinks} referências cruzadas, ${totalKb} KB no total (maior arquivo: ${maxBookName} com ${maxKb} KB).`
    );
    console.log(`[build-bible-xrefs] Teste Gn 1:1 -> ${sampleGn11.join(', ') || 'nenhum'}`);
    console.log(`[build-bible-xrefs] Teste Êx 13:20 -> ${sampleEx1320.join(', ') || 'nenhum'}`);
  } catch (err) {
    writeFallbackAndExit(
      `Falha ao gerar base de referências cruzadas OpenBible.info: ${err && err.message ? err.message : String(err)}`
    );
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch (err) {
      // Ignora erro na remoção do temporário
    }
  }
}

buildDataset();

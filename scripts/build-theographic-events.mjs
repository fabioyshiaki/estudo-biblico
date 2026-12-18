// Leveza (18/12/2026): dado de recurso vira modulo de Aplicacoes (.ebapp)
// no tablet, nao embutido no APK. Este script so gera dados quando chamado
// de proposito para montar o modulo: EBAPP_MODULES=1 node scripts/build-theographic-events.mjs
if (process.env.EBAPP_MODULES !== '1') {
  console.log('[leveza] Geracao embutida desativada; use EBAPP_MODULES=1 para gerar o modulo .ebapp.');
  process.exit(0);
}

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const REPO_URL = 'https://github.com/robertrouse/theographic-bible-metadata.git';
const OUT_FILE = path.resolve(process.cwd(), 'www/data/theographic-events.json');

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

const ERA_ORDER_FALLBACK_YEAR = {
  creation_patriarchs: -2200,
  exodus_wilderness: -1440,
  conquest_judges: -1200,
  united_kingdom: -1000,
  divided_kingdom: -750,
  exile_return: -500,
  life_of_jesus: 28,
  early_church: 55
};

function findJsonFile(rootDir, targetFileName) {
  const targetLower = targetFileName.toLowerCase();
  const queue = [rootDir];

  while (queue.length) {
    const dir = queue.shift();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (err) {
      continue;
    }
    for (const ent of entries) {
      if (ent.name === '.git' || ent.name === 'node_modules') continue;
      const fullPath = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        queue.push(fullPath);
      } else if (ent.isFile() && ent.name.toLowerCase() === targetLower) {
        return fullPath;
      }
    }
  }
  return '';
}

function readRecords(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, 'utf8');
  const parsed = JSON.parse(raw);
  const arr = Array.isArray(parsed)
    ? parsed
    : (parsed && Array.isArray(parsed.records) ? parsed.records : []);

  return arr
    .filter((item) => item && typeof item === 'object')
    .map((item) => {
      if (item.fields && typeof item.fields === 'object') {
        return {
          recId: String(item.id || item.fields.id || '').trim(),
          fields: item.fields
        };
      }
      return {
        recId: String(item.id || item.recordId || '').trim(),
        fields: item
      };
    });
}

function toArray(val) {
  if (Array.isArray(val)) return val;
  if (val === undefined || val === null || val === '') return [];
  return [val];
}

function firstScalar(val) {
  if (Array.isArray(val)) {
    return val.length ? val[0] : '';
  }
  return val ?? '';
}

function parseBookNum(rawBook) {
  if (typeof rawBook === 'number' && rawBook >= 1 && rawBook <= 66) {
    return Math.trunc(rawBook);
  }
  const str = String(firstScalar(rawBook) || '').trim();
  if (!str) return 0;
  if (/^\d{1,2}$/.test(str)) {
    const n = Number(str);
    return n >= 1 && n <= 66 ? n : 0;
  }
  const key = str.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
  return BOOK_NUM_MAP[key] || 0;
}

function parseOsisRef(raw) {
  const str = String(raw || '').trim();
  if (!str) return null;
  const firstPart = str.split('-')[0].trim();
  const m = /^([1-3]?\s*[A-Za-z]+)[.\s]+(\d{1,3})[.:](\d{1,3})$/.exec(firstPart);
  if (!m) return null;
  const book = parseBookNum(m[1]);
  const chapter = Number(m[2]);
  const verse = Number(m[3]);
  if (book >= 1 && book <= 66 && chapter > 0 && verse > 0) {
    return { book, chapter, verse };
  }
  return null;
}

function parseVerseFromRecord(fields) {
  if (!fields || typeof fields !== 'object') return null;

  const refCandidates = [
    fields.osisRef,
    fields.osis,
    fields.ref,
    fields.verseID,
    fields.verseId
  ];
  for (const cand of refCandidates) {
    const parsed = parseOsisRef(firstScalar(cand));
    if (parsed) return parsed;
  }

  const book = parseBookNum(fields.bookNum ?? fields.bookNumber ?? fields.book ?? fields.bookName);
  const chapter = Number(firstScalar(fields.chapterNum ?? fields.chapterNumber ?? fields.chapter));
  const verse = Number(firstScalar(fields.verseNum ?? fields.verseNumber ?? fields.verse));
  if (book >= 1 && book <= 66 && Number.isFinite(chapter) && chapter > 0 && Number.isFinite(verse) && verse > 0) {
    return { book, chapter: Math.trunc(chapter), verse: Math.trunc(verse) };
  }
  return null;
}

function parseYearNumber(raw, periodMap = null) {
  const val = firstScalar(raw);
  if (val === undefined || val === null || val === '') return null;

  if (typeof val === 'number' && Number.isFinite(val)) {
    const n = Math.trunc(val);
    return n !== 0 ? n : null;
  }

  const str = String(val).trim();
  if (!str) return null;

  if (periodMap && periodMap.has(str)) {
    return periodMap.get(str);
  }

  if (/^-?\d{1,5}$/.test(str)) {
    const n = Number(str);
    return Number.isFinite(n) && n !== 0 ? Math.trunc(n) : null;
  }

  const bcMatch = /(\d{1,5})\s*(?:BC|B\.C\.|a\.C\.)/i.exec(str);
  if (bcMatch) {
    const n = Number(bcMatch[1]);
    return Number.isFinite(n) && n > 0 ? -Math.trunc(n) : null;
  }

  const adMatch = /(?:AD|A\.D\.|d\.C\.)\s*(\d{1,4})|(\d{1,4})\s*(?:AD|A\.D\.|d\.C\.)/i.exec(str);
  if (adMatch) {
    const n = Number(adMatch[1] || adMatch[2]);
    return Number.isFinite(n) && n > 0 ? Math.trunc(n) : null;
  }

  // Formato ISO negativo ou positivo (ex.: "-4004-01-01" ou "0030-04-03")
  const isoMatch = /^(-?\d{1,5})(?:-\d{2}){1,2}/.exec(str);
  if (isoMatch) {
    const n = Number(isoMatch[1]);
    return Number.isFinite(n) && n !== 0 ? Math.trunc(n) : null;
  }

  return null;
}

function inferEra(startYear, firstRef, titleEn) {
  const lowTitle = String(titleEn || '').toLowerCase();
  const book = firstRef ? firstRef.book : 0;

  if (book >= 40 && book <= 43) return 'life_of_jesus';
  if (book >= 44 && book <= 66) return 'early_church';

  if (startYear !== null) {
    if (startYear <= -1800) return 'creation_patriarchs';
    if (startYear <= -1407) return 'exodus_wilderness';
    if (startYear <= -1051) return 'conquest_judges';
    if (startYear <= -931) return 'united_kingdom';
    if (startYear <= -587) return 'divided_kingdom';
    if (startYear <= -5) return 'exile_return';
    if (startYear <= 30 && !/pentecost|acts|paul|peter|stephen|church/i.test(lowTitle)) {
      return 'life_of_jesus';
    }
    return 'early_church';
  }

  if (book === 1 || book === 18) return 'creation_patriarchs';
  if (book >= 2 && book <= 5) return 'exodus_wilderness';
  if (book >= 6 && book <= 8) return 'conquest_judges';
  if (book === 9 || book === 10 || book === 13) return 'united_kingdom';
  if (book >= 15 && book <= 17) return 'exile_return';
  if (book >= 11 && book <= 39) return 'divided_kingdom';
  return 'creation_patriarchs';
}

function compressVersesToRanges(verseList) {
  if (!Array.isArray(verseList) || !verseList.length) return [];

  const sorted = verseList
    .slice()
    .sort((a, b) => (a.book - b.book) || (a.chapter - b.chapter) || (a.verse - b.verse));

  const deduped = [];
  for (const v of sorted) {
    const prev = deduped[deduped.length - 1];
    if (prev && prev.book === v.book && prev.chapter === v.chapter && prev.verse === v.verse) {
      continue;
    }
    deduped.push(v);
  }

  // Agrupa versículos consecutivos dentro do mesmo livro/capítulo
  const ranges = [];
  for (const v of deduped) {
    const cur = ranges[ranges.length - 1];
    if (
      cur &&
      cur[0] === v.book &&
      cur[3] === v.chapter &&
      v.verse === cur[4] + 1
    ) {
      cur[4] = v.verse;
    } else if (
      cur &&
      cur[0] === v.book &&
      v.chapter === cur[3] + 1 &&
      v.verse === 1 &&
      cur[4] >= 10
    ) {
      // Continua intervalo contínuo entre capítulos consecutivos (ex.: Gn 1:1–2:3)
      cur[3] = v.chapter;
      cur[4] = v.verse;
    } else {
      ranges.push([v.book, v.chapter, v.verse, v.chapter, v.verse]);
    }
  }

  return ranges;
}

function writeFallbackAndExit(reason) {
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  if (fs.existsSync(OUT_FILE)) {
    console.warn(`::warning::${reason} — mantendo ${OUT_FILE} existente.`);
    return;
  }
  const emptyPayload = {
    v: 1,
    source: 'fallback',
    events: [],
    chapters: {}
  };
  fs.writeFileSync(OUT_FILE, JSON.stringify(emptyPayload), 'utf8');
  console.warn(`::warning::${reason} — gerado arquivo de fallback vazio em ${OUT_FILE}.`);
}

function buildDataset() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'theographic-events-'));
  try {
    console.log('[build-theographic-events] Clonando Theographic Bible Metadata...');
    execFileSync('git', ['clone', '--depth', '1', REPO_URL, tmpDir], {
      stdio: 'pipe',
      timeout: 120000
    });

    const eventsPath = findJsonFile(tmpDir, 'events.json');
    const versesPath = findJsonFile(tmpDir, 'verses.json');
    const peoplePath = findJsonFile(tmpDir, 'people.json');
    const placesPath = findJsonFile(tmpDir, 'places.json');
    const periodsPath = findJsonFile(tmpDir, 'periods.json');

    if (!eventsPath) {
      throw new Error('Arquivo events.json não encontrado no repositório theographic-bible-metadata.');
    }

    const eventRecords = readRecords(eventsPath);
    const verseRecords = readRecords(versesPath);
    const peopleRecords = readRecords(peoplePath);
    const placeRecords = readRecords(placesPath);
    const periodRecords = readRecords(periodsPath);

    console.log(
      `[build-theographic-events] Lidos: ${eventRecords.length} eventos, ${verseRecords.length} versículos, ${peopleRecords.length} pessoas, ${placesPath ? placeRecords.length : 0} lugares, ${periodRecords.length} períodos.`
    );
    if (eventRecords.length) {
      console.log('[build-theographic-events] Chaves events[0]:', Object.keys(eventRecords[0].fields).join(', '));
    }

    // 1. Mapas auxiliares de períodos, pessoas e lugares
    const periodMap = new Map();
    for (const pr of periodRecords) {
      const f = pr.fields;
      const yr = parseYearNumber(f.yearNum ?? f.year ?? f.minYear ?? f.formattedYear ?? f.name);
      if (yr === null) continue;
      if (pr.recId) periodMap.set(pr.recId, yr);
      const pid = String(firstScalar(f.yearNum ?? f.id ?? '')).trim();
      if (pid && !periodMap.has(pid)) periodMap.set(pid, yr);
    }

    const peopleNameMap = new Map();
    for (const pr of peopleRecords) {
      const f = pr.fields;
      const nameEn = String(
        firstScalar(f.name) ||
        firstScalar(f.displayTitle) ||
        firstScalar(f.personLookup) ||
        ''
      ).replace(/_/g, ' ').replace(/\s+\d+$/, '').trim();
      if (!nameEn) continue;
      if (pr.recId) peopleNameMap.set(pr.recId, nameEn);
      const slug = String(firstScalar(f.personLookup ?? f.personID ?? '')).trim();
      if (slug && !peopleNameMap.has(slug)) peopleNameMap.set(slug, nameEn);
    }

    const placeNameMap = new Map();
    for (const pl of placeRecords) {
      const f = pl.fields;
      const label = String(
        firstScalar(f.displayTitle) ||
        firstScalar(f.kjvName) ||
        firstScalar(f.esvName) ||
        firstScalar(f.name) ||
        ''
      ).replace(/\s+\d+$/, '').trim();
      if (!label) continue;
      if (pl.recId) placeNameMap.set(pl.recId, label);
      const slug = String(firstScalar(f.placeLookup ?? f.placeID ?? '')).trim();
      if (slug && !placeNameMap.has(slug)) placeNameMap.set(slug, label);
    }

    // 2. Primeira passagem pelos eventos
    const rawEvents = [];
    const eventIdxByKey = new Map();

    for (const rec of eventRecords) {
      const f = rec.fields;
      const titleEn = String(
        firstScalar(f.title) ||
        firstScalar(f.eventName) ||
        firstScalar(f.name) ||
        firstScalar(f.displayTitle) ||
        ''
      ).replace(/\s+/g, ' ').trim();
      if (!titleEn) continue;

      const startYear = parseYearNumber(
        f.startDate ?? f.startYear ?? f.yearNum ?? f.year ?? f.minYear,
        periodMap
      );
      const duration = String(firstScalar(f.duration ?? f.length ?? '')).trim();
      const sortKeyNum = Number(firstScalar(f.sortKey ?? f.eventID ?? ''));

      const participants = [];
      const seenP = new Set();
      for (const rawP of [...toArray(f.participants), ...toArray(f.people)]) {
        const key = String(rawP || '').trim();
        if (!key) continue;
        const nameEn = peopleNameMap.get(key) || (!/^rec[A-Za-z0-9]{10,}$/.test(key) ? key : '');
        if (!nameEn) continue;
        const low = nameEn.toLowerCase();
        if (!seenP.has(low)) {
          seenP.add(low);
          participants.push(nameEn);
        }
      }

      const locations = [];
      const seenL = new Set();
      for (const rawL of [...toArray(f.locations), ...toArray(f.places)]) {
        const key = String(rawL || '').trim();
        if (!key) continue;
        const label = placeNameMap.get(key) || (!/^rec[A-Za-z0-9]{10,}$/.test(key) ? key : '');
        if (!label) continue;
        const low = label.toLowerCase();
        if (!seenL.has(low)) {
          seenL.add(low);
          locations.push(label);
        }
      }

      const rawIdx = rawEvents.length;
      const item = {
        rawIdx,
        recId: rec.recId,
        fields: f,
        titleEn,
        startYear,
        duration,
        sortKeyNum: Number.isFinite(sortKeyNum) ? sortKeyNum : null,
        participants: participants.slice(0, 24),
        locations: locations.slice(0, 14),
        predecessors: new Set(),
        successors: new Set(),
        verses: [],
        verseSigSet: new Set()
      };
      rawEvents.push(item);

      const keys = [
        rec.recId,
        String(firstScalar(f.eventID ?? f.eventId ?? '')).trim(),
        titleEn
      ];
      for (const k of keys) {
        if (k && !eventIdxByKey.has(k)) {
          eventIdxByKey.set(k, rawIdx);
        }
      }
    }

    const resolveEventIdx = (val) => {
      const key = String(val || '').trim();
      if (!key) return -1;
      return eventIdxByKey.has(key) ? eventIdxByKey.get(key) : -1;
    };

    // 3. Vincula predecessores e sucessores entre eventos
    for (const ev of rawEvents) {
      const f = ev.fields;
      const rawPreds = [
        ...toArray(f.predecessor),
        ...toArray(f.predecessors),
        ...toArray(f.previousEvent)
      ];
      for (const rp of rawPreds) {
        const pIdx = resolveEventIdx(rp);
        if (pIdx >= 0 && pIdx !== ev.rawIdx) {
          ev.predecessors.add(pIdx);
          rawEvents[pIdx].successors.add(ev.rawIdx);
        }
      }
    }

    // 4. Vincula versículos (lendo tanto verses.json quanto events.json)
    const verseRefByRecId = new Map();

    const attachVerseToEvent = (evIdx, ref) => {
      if (evIdx < 0 || !ref) return;
      const ev = rawEvents[evIdx];
      if (!ev) return;
      const sig = `${ref.book}:${ref.chapter}:${ref.verse}`;
      if (ev.verseSigSet.has(sig)) return;
      ev.verseSigSet.add(sig);
      ev.verses.push(ref);
    };

    for (const vr of verseRecords) {
      const ref = parseVerseFromRecord(vr.fields);
      if (!ref) continue;
      if (vr.recId) verseRefByRecId.set(vr.recId, ref);
      const osis = String(firstScalar(vr.fields.osisRef ?? vr.fields.osis ?? '')).trim();
      if (osis) verseRefByRecId.set(osis, ref);

      const linkedEvents = [
        ...toArray(vr.fields.events),
        ...toArray(vr.fields.event),
        ...toArray(vr.fields.eventsDescribed)
      ];
      for (const rawEv of linkedEvents) {
        const evIdx = resolveEventIdx(rawEv);
        if (evIdx >= 0) attachVerseToEvent(evIdx, ref);
      }
    }

    for (const ev of rawEvents) {
      for (const rawV of toArray(ev.fields.verses)) {
        const key = String(rawV || '').trim();
        if (!key) continue;
        const ref = verseRefByRecId.get(key) || parseOsisRef(key);
        if (ref) attachVerseToEvent(ev.rawIdx, ref);
      }
    }

    // 5. Calcula primeira referência, intervalos de versículos, era e ordenação cronológica
    for (const ev of rawEvents) {
      ev.ranges = compressVersesToRanges(ev.verses);
      ev.verseCount = ev.verses.length;
      ev.firstRef = ev.ranges.length
        ? { book: ev.ranges[0][0], chapter: ev.ranges[0][1], verse: ev.ranges[0][2] }
        : null;
      ev.era = inferEra(ev.startYear, ev.firstRef, ev.titleEn);
      ev.effectiveYear = ev.startYear !== null
        ? ev.startYear
        : (ERA_ORDER_FALLBACK_YEAR[ev.era] ?? 0);
    }

    const sortedEvents = rawEvents.slice().sort((a, b) => {
      if (a.effectiveYear !== b.effectiveYear) return a.effectiveYear - b.effectiveYear;
      if (a.sortKeyNum !== null && b.sortKeyNum !== null && a.sortKeyNum !== b.sortKeyNum) {
        return a.sortKeyNum - b.sortKeyNum;
      }
      const ab = a.firstRef ? a.firstRef.book : 999;
      const bb = b.firstRef ? b.firstRef.book : 999;
      if (ab !== bb) return ab - bb;
      const ac = a.firstRef ? a.firstRef.chapter : 999;
      const bc = b.firstRef ? b.firstRef.chapter : 999;
      if (ac !== bc) return ac - bc;
      const av = a.firstRef ? a.firstRef.verse : 999;
      const bv = b.firstRef ? b.firstRef.verse : 999;
      if (av !== bv) return av - bv;
      return a.titleEn.localeCompare(b.titleEn);
    });

    const oldToNewIdx = new Map();
    sortedEvents.forEach((ev, newIdx) => {
      oldToNewIdx.set(ev.rawIdx, newIdx);
    });

    // 6. Monta índice de capítulos -> versículos -> eventos (ordenados do mais específico ao mais amplo)
    const chapters = {};
    let totalVerseLinks = 0;

    sortedEvents.forEach((ev, newIdx) => {
      for (const ref of ev.verses) {
        const chapKey = `${ref.book}:${ref.chapter}`;
        if (!chapters[chapKey]) chapters[chapKey] = {};
        const vKey = String(ref.verse);
        if (!chapters[chapKey][vKey]) chapters[chapKey][vKey] = [];
        chapters[chapKey][vKey].push(newIdx);
        totalVerseLinks++;
      }
    });

    for (const chapObj of Object.values(chapters)) {
      for (const vKey of Object.keys(chapObj)) {
        chapObj[vKey].sort((idxA, idxB) => {
          const ca = sortedEvents[idxA].verseCount || 99999;
          const cb = sortedEvents[idxB].verseCount || 99999;
          if (ca !== cb) return ca - cb;
          return idxA - idxB;
        });
      }
    }

    // 7. Serialização compacta
    let withDates = 0;
    let withLinks = 0;
    const compactEvents = sortedEvents.map((ev) => {
      if (ev.startYear !== null) withDates++;
      if (ev.verseCount > 0) withLinks++;

      const preds = Array.from(ev.predecessors)
        .map((oldId) => oldToNewIdx.get(oldId))
        .filter((n) => n !== undefined)
        .sort((a, b) => a - b);

      const succs = Array.from(ev.successors)
        .map((oldId) => oldToNewIdx.get(oldId))
        .filter((n) => n !== undefined)
        .sort((a, b) => a - b);

      return [
        ev.titleEn,
        ev.startYear,
        ev.duration,
        ev.era,
        ev.verseCount,
        ev.ranges,
        ev.participants,
        ev.locations,
        preds,
        succs
      ];
    });

    fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
    const payload = {
      v: 1,
      source: 'Theographic Bible Metadata (CC BY-SA 4.0)',
      events: compactEvents,
      chapters
    };

    const jsonText = JSON.stringify(payload);
    fs.writeFileSync(OUT_FILE, jsonText, 'utf8');

    const sizeKb = (Buffer.byteLength(jsonText, 'utf8') / 1024).toFixed(1);
    console.log(
      `[build-theographic-events] Gerado ${OUT_FILE}: ${compactEvents.length} eventos ` +
      `(com data=${withDates}, com versículos=${withLinks}), ${totalVerseLinks} vínculos, ${sizeKb} KB.`
    );

    const sampleIdx = (chapters['2:13'] && chapters['2:13']['20']) || [];
    const sampleNames = sampleIdx.map((i) => `${compactEvents[i][0]} (${compactEvents[i][1]})`);
    console.log(`[build-theographic-events] Verificação Êx 13:20 -> ${sampleNames.join(', ') || 'nenhum'}`);
  } catch (err) {
    writeFallbackAndExit(
      `Falha ao gerar base Theographic de eventos: ${err && err.message ? err.message : String(err)}`
    );
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch (err) {
      // Ignora erro na limpeza do diretório temporário
    }
  }
}

buildDataset();

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const REPO_URL = 'https://github.com/robertrouse/theographic-bible-metadata.git';
const OUT_FILE = path.resolve(process.cwd(), 'www/data/theographic-people.json');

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

function normalizeGender(raw) {
  const s = String(firstScalar(raw) || '').trim().toLowerCase();
  if (!s) return '';
  if (s === 'm' || s === 'male' || s === 'masculino') return 'M';
  if (s === 'f' || s === 'female' || s === 'feminino') return 'F';
  return '';
}

function formatYearValue(raw, periodMap) {
  const val = firstScalar(raw);
  if (val === undefined || val === null || val === '') return '';

  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return '';
    if (periodMap.has(trimmed)) {
      return periodMap.get(trimmed);
    }
    if (/^-?\d+$/.test(trimmed)) {
      const n = Number(trimmed);
      if (n < 0) return `${Math.abs(n)} BC`;
      if (n > 0) return `${n} AD`;
      return '';
    }
    return trimmed;
  }

  if (typeof val === 'number' && Number.isFinite(val)) {
    const n = Math.trunc(val);
    if (n < 0) return `${Math.abs(n)} BC`;
    if (n > 0) return `${n} AD`;
  }
  return '';
}

function resolvePlaceLabel(raw, placeMap) {
  const val = firstScalar(raw);
  if (!val) return '';
  const str = String(val).trim();
  if (!str) return '';
  if (placeMap.has(str)) return placeMap.get(str);
  if (/^rec[A-Za-z0-9]{10,}$/.test(str)) return '';
  return str.replace(/\s+\d+$/, '').trim();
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

function cleanPersonName(fields) {
  const raw = String(
    firstScalar(fields.name) ||
    firstScalar(fields.displayTitle) ||
    firstScalar(fields.personLookup) ||
    ''
  ).trim();
  return raw.replace(/_/g, ' ').replace(/\s+\d+$/, '').trim();
}

function extractDisambig(fields, cleanName) {
  const display = String(firstScalar(fields.displayTitle) || '').trim();
  if (display && display.toLowerCase() !== cleanName.toLowerCase()) {
    const paren = /\(([^)]{2,60})\)/.exec(display);
    if (paren && paren[1]) return paren[1].trim();
  }
  const also = String(firstScalar(fields.alsoCalled) || '').trim();
  if (also && also.length <= 45) return also;
  return '';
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
    people: [],
    chapters: {}
  };
  fs.writeFileSync(OUT_FILE, JSON.stringify(emptyPayload), 'utf8');
  console.warn(`::warning::${reason} — gerado arquivo de fallback vazio em ${OUT_FILE}.`);
}

function buildDataset() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'theographic-people-'));
  try {
    console.log('[build-theographic-people] Clonando Theographic Bible Metadata...');
    execFileSync('git', ['clone', '--depth', '1', REPO_URL, tmpDir], {
      stdio: 'pipe',
      timeout: 120000
    });

    const peoplePath = findJsonFile(tmpDir, 'people.json');
    const versesPath = findJsonFile(tmpDir, 'verses.json');
    const placesPath = findJsonFile(tmpDir, 'places.json');
    const periodsPath = findJsonFile(tmpDir, 'periods.json');

    if (!peoplePath) {
      throw new Error('Arquivo people.json não encontrado no repositório theographic-bible-metadata.');
    }

    const peopleRecords = readRecords(peoplePath);
    const verseRecords = readRecords(versesPath);
    const placeRecords = readRecords(placesPath);
    const periodRecords = readRecords(periodsPath);

    console.log(
      `[build-theographic-people] Lidos: ${peopleRecords.length} pessoas, ${verseRecords.length} versículos, ${placeRecords.length} lugares, ${periodRecords.length} períodos.`
    );
    if (peopleRecords.length) {
      console.log('[build-theographic-people] Chaves people[0]:', Object.keys(peopleRecords[0].fields).join(', '));
    }
    if (verseRecords.length) {
      console.log('[build-theographic-people] Chaves verses[0]:', Object.keys(verseRecords[0].fields).join(', '));
    }

    // 1. Mapas auxiliares de períodos (anos) e lugares
    const periodMap = new Map();
    for (const pr of periodRecords) {
      const f = pr.fields;
      const formatted = formatYearValue(
        f.formattedYear ?? f.yearNum ?? f.year ?? f.minYear ?? f.name,
        new Map()
      );
      if (pr.recId && formatted) periodMap.set(pr.recId, formatted);
      const pid = String(firstScalar(f.yearNum ?? f.id ?? '')).trim();
      if (pid && formatted && !periodMap.has(pid)) periodMap.set(pid, formatted);
    }

    const placeMap = new Map();
    for (const pl of placeRecords) {
      const f = pl.fields;
      const label = String(
        firstScalar(f.displayTitle) ||
        firstScalar(f.kjvName) ||
        firstScalar(f.esvName) ||
        firstScalar(f.name) ||
        ''
      ).replace(/\s+\d+$/, '').trim();
      if (pl.recId && label) placeMap.set(pl.recId, label);
      const slug = String(firstScalar(f.placeLookup || f.placeID || '')).trim();
      if (slug && label) placeMap.set(slug, label);
    }

    // 2. Primeira passagem: cria a tabela de pessoas e os índices por recId / personID / lookup
    const nodes = [];
    const personIndexByKey = new Map();

    for (const rec of peopleRecords) {
      const f = rec.fields;
      const nameEn = cleanPersonName(f);
      if (!nameEn) continue;

      const idx = nodes.length;
      const node = {
        idx,
        recId: rec.recId,
        fields: f,
        nameEn,
        gender: normalizeGender(f.gender),
        birthYear: formatYearValue(f.birthYear ?? f.minYear, periodMap),
        deathYear: formatYearValue(f.deathYear ?? f.maxYear, periodMap),
        birthPlaceEn: resolvePlaceLabel(f.birthPlace, placeMap),
        deathPlaceEn: resolvePlaceLabel(f.deathPlace, placeMap),
        disambig: extractDisambig(f, nameEn),
        father: -1,
        mother: -1,
        partners: new Set(),
        children: new Set(),
        siblings: new Set()
      };

      nodes.push(node);

      const keys = [
        rec.recId,
        String(firstScalar(f.personID ?? f.personId ?? '')).trim(),
        String(firstScalar(f.personLookup ?? f.slug ?? '')).trim()
      ];
      for (const k of keys) {
        if (k && !personIndexByKey.has(k)) {
          personIndexByKey.set(k, idx);
        }
      }
    }

    const resolvePersonIdx = (refVal) => {
      if (refVal === undefined || refVal === null) return -1;
      const key = String(refVal).trim();
      if (!key) return -1;
      return personIndexByKey.has(key) ? personIndexByKey.get(key) : -1;
    };

    // 3. Segunda passagem: vincula pai, mãe, cônjuges/parceiros, filhos e irmãos com simetria completa
    for (const node of nodes) {
      const f = node.fields;

      for (const rawFather of toArray(f.father)) {
        const fIdx = resolvePersonIdx(rawFather);
        if (fIdx >= 0 && fIdx !== node.idx) {
          node.father = fIdx;
          nodes[fIdx].children.add(node.idx);
          break;
        }
      }

      for (const rawMother of toArray(f.mother)) {
        const mIdx = resolvePersonIdx(rawMother);
        if (mIdx >= 0 && mIdx !== node.idx) {
          node.mother = mIdx;
          nodes[mIdx].children.add(node.idx);
          break;
        }
      }

      const rawPartners = [
        ...toArray(f.partners),
        ...toArray(f.partner),
        ...toArray(f.spouses),
        ...toArray(f.spouse)
      ];
      for (const rawP of rawPartners) {
        const pIdx = resolvePersonIdx(rawP);
        if (pIdx >= 0 && pIdx !== node.idx) {
          node.partners.add(pIdx);
          nodes[pIdx].partners.add(node.idx);
        }
      }

      for (const rawChild of toArray(f.children)) {
        const cIdx = resolvePersonIdx(rawChild);
        if (cIdx >= 0 && cIdx !== node.idx) {
          node.children.add(cIdx);
          const child = nodes[cIdx];
          if (node.gender === 'F') {
            if (child.mother < 0) child.mother = node.idx;
          } else {
            if (child.father < 0) child.father = node.idx;
          }
        }
      }

      const rawSiblings = [
        ...toArray(f.siblings),
        ...toArray(f.halfSiblingsSameMother),
        ...toArray(f.halfSiblingsSameFather)
      ];
      for (const rawSib of rawSiblings) {
        const sIdx = resolvePersonIdx(rawSib);
        if (sIdx >= 0 && sIdx !== node.idx) {
          node.siblings.add(sIdx);
          nodes[sIdx].siblings.add(node.idx);
        }
      }
    }

    // Garante vínculo de parceria entre pai e mãe de qualquer filho e irmãos compartilhados
    for (const node of nodes) {
      if (node.father >= 0 && node.mother >= 0 && node.father !== node.mother) {
        nodes[node.father].partners.add(node.mother);
        nodes[node.mother].partners.add(node.father);
      }
      if (node.father >= 0) {
        for (const sibIdx of nodes[node.father].children) {
          if (sibIdx !== node.idx) node.siblings.add(sibIdx);
        }
      }
      if (node.mother >= 0) {
        for (const sibIdx of nodes[node.mother].children) {
          if (sibIdx !== node.idx) node.siblings.add(sibIdx);
        }
      }
    }

    // 4. Mapa de versículos -> pessoas
    const chapters = {};
    const verseMetaByRecId = new Map();
    const verseSeenSet = new Set();
    let totalVerseLinks = 0;

    function addVerseLink(ref, personIdx) {
      if (!ref || personIdx < 0) return;
      const sig = `${ref.book}:${ref.chapter}:${ref.verse}:${personIdx}`;
      if (verseSeenSet.has(sig)) return;
      verseSeenSet.add(sig);

      const chapKey = `${ref.book}:${ref.chapter}`;
      if (!chapters[chapKey]) chapters[chapKey] = {};
      const vKey = String(ref.verse);
      if (!chapters[chapKey][vKey]) chapters[chapKey][vKey] = [];
      chapters[chapKey][vKey].push(personIdx);
      totalVerseLinks++;
    }

    for (const vr of verseRecords) {
      const ref = parseVerseFromRecord(vr.fields);
      if (!ref) continue;
      if (vr.recId) verseMetaByRecId.set(vr.recId, ref);
      const osis = String(firstScalar(vr.fields.osisRef ?? vr.fields.osis ?? '')).trim();
      if (osis) verseMetaByRecId.set(osis, ref);

      const linkedPeople = [
        ...toArray(vr.fields.people),
        ...toArray(vr.fields.person)
      ];
      for (const rawP of linkedPeople) {
        const pIdx = resolvePersonIdx(rawP);
        if (pIdx >= 0) addVerseLink(ref, pIdx);
      }
    }

    for (const node of nodes) {
      for (const rawV of toArray(node.fields.verses)) {
        const key = String(rawV || '').trim();
        if (!key) continue;
        const ref = verseMetaByRecId.get(key) || parseOsisRef(key);
        if (ref) addVerseLink(ref, node.idx);
      }
    }

    // 5. Serialização compacta
    let withFather = 0;
    let withMother = 0;
    let withPartners = 0;
    let withChildren = 0;

    const compactPeople = nodes.map((n) => {
      if (n.father >= 0) withFather++;
      if (n.mother >= 0) withMother++;
      if (n.partners.size > 0) withPartners++;
      if (n.children.size > 0) withChildren++;

      return [
        n.nameEn,
        n.gender,
        n.birthYear,
        n.deathYear,
        n.birthPlaceEn,
        n.deathPlaceEn,
        n.father,
        n.mother,
        Array.from(n.partners),
        Array.from(n.children),
        Array.from(n.siblings),
        n.disambig
      ];
    });

    fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
    const payload = {
      v: 1,
      source: 'Theographic Bible Metadata (CC BY-SA 4.0)',
      people: compactPeople,
      chapters
    };

    const jsonText = JSON.stringify(payload);
    fs.writeFileSync(OUT_FILE, jsonText, 'utf8');

    const sizeKb = (Buffer.byteLength(jsonText, 'utf8') / 1024).toFixed(1);
    console.log(
      `[build-theographic-people] Gerado ${OUT_FILE}: ${compactPeople.length} pessoas ` +
      `(pai=${withFather}, mãe=${withMother}, cônjuges=${withPartners}, filhos=${withChildren}), ` +
      `${totalVerseLinks} vínculos de versículos, ${sizeKb} KB.`
    );

    const jacobNode = nodes.find((n) => n.nameEn === 'Jacob' && n.children.size >= 10);
    if (jacobNode) {
      const pNames = Array.from(jacobNode.partners).map((i) => nodes[i].nameEn);
      console.log(
        `[build-theographic-people] Teste Jacó: pai=${jacobNode.father >= 0 ? nodes[jacobNode.father].nameEn : '-'}, ` +
        `mãe=${jacobNode.mother >= 0 ? nodes[jacobNode.mother].nameEn : '-'}, ` +
        `esposas=[${pNames.join(', ')}], filhos=${jacobNode.children.size}`
      );
    }
  } catch (err) {
    writeFallbackAndExit(
      `Falha ao gerar base Theographic de pessoas: ${err && err.message ? err.message : String(err)}`
    );
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch (err) {
      // Ignora erro ao remover pasta temporária
    }
  }
}

buildDataset();

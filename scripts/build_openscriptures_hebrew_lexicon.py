#!/usr/bin/env python3
"""
Compilador independente do banco SQLite `hebrew_lexicon.db` (Python puro sobre XML da Open Scriptures).
Fonte única e exclusiva: Open Scriptures HebrewLexicon (Brown-Driver-Briggs, Strong e LexicalIndex).
Repositório oficial: https://github.com/openscriptures/HebrewLexicon
Licença da fonte: CC BY 4.0 (índices/XML Open Scriptures) e Domínio Público (BDB / Strong).

Isolamento por autor:
- Grava exclusivamente `hebrew_lexicon.db` com `project_id = openscriptures_hebrew_lexicon` em `source_meta`.
- Estrutura dedicada a raízes hebraicas/aramaicas, verbetes completos do BDB, verbetes de Strong,
  índice cruzado Strong <-> BDB <-> TWOT e índice invertido de versículos do AT citados no BDB.
"""

import argparse
import datetime
import json
import re
import sqlite3
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path

XML_LANG_ATTR = "{http://www.w3.org/XML/1998/namespace}lang"
XML_ID_ATTR = "{http://www.w3.org/XML/1998/namespace}id"

IGNORED_DIRS = {".git", "__pycache__", "node_modules", ".github", "docs", "schemas", "schema"}

# Faixa Unicode de sinais de cantilação e pontos vocálicos hebraicos (U+0591..U+05C7)
RE_HEBREW_DIACRITICS = re.compile(r"[\u0591-\u05C7]")
RE_STRONG_NUM = re.compile(r"[Hh]?0*(\d{1,4})([a-zA-Z]?)")
RE_REF_BOOK_CV = re.compile(r"\b([1-3]?\s?[A-Za-z]{2,12})\.?[\s.]+(\d{1,3})[:.](\d{1,3})\b")

OT_BOOK_ALIASES = {
    # 1–5 Pentateuco
    "gen": 1, "gn": 1, "genesis": 1, "ge": 1,
    "exod": 2, "ex": 2, "exo": 2, "exodus": 2,
    "lev": 3, "lv": 3, "leviticus": 3, "le": 3,
    "num": 4, "nu": 4, "nm": 4, "numbers": 4, "nb": 4,
    "deut": 5, "dt": 5, "deu": 5, "deuteronomy": 5, "de": 5,
    # 6–17 Históricos
    "josh": 6, "jos": 6, "joshua": 6, "jsh": 6,
    "judg": 7, "jdg": 7, "jg": 7, "judges": 7, "jgs": 7,
    "ruth": 8, "ru": 8, "rut": 8, "rth": 8,
    "1sam": 9, "1sa": 9, "1s": 9, "1sm": 9, "1samuel": 9,
    "2sam": 10, "2sa": 10, "2s": 10, "2sm": 10, "2samuel": 10,
    "1kgs": 11, "1ki": 11, "1k": 11, "1kg": 11, "1kings": 11,
    "2kgs": 12, "2ki": 12, "2k": 12, "2kg": 12, "2kings": 12,
    "1chr": 13, "1ch": 13, "1chron": 13, "1chronicles": 13,
    "2chr": 14, "2ch": 14, "2chron": 14, "2chronicles": 14,
    "ezra": 15, "ezr": 15,
    "neh": 16, "ne": 16, "nehemiah": 16,
    "esth": 17, "est": 17, "es": 17, "esther": 17,
    # 18–22 Poéticos
    "job": 18, "jb": 18,
    "ps": 19, "psa": 19, "pss": 19, "psalm": 19, "psalms": 19,
    "prov": 20, "pr": 20, "pro": 20, "prv": 20, "proverbs": 20,
    "eccl": 21, "ec": 21, "ecc": 21, "qoh": 21, "ecclesiastes": 21,
    "song": 22, "sng": 22, "ct": 22, "cant": 22, "ss": 22, "sos": 22, "canticles": 22, "songofsongs": 22,
    # 23–27 Profetas Maiores
    "isa": 23, "is": 23, "isaiah": 23,
    "jer": 24, "je": 24, "jr": 24, "jeremiah": 24,
    "lam": 25, "la": 25, "lamentations": 25,
    "ezek": 26, "ezk": 26, "ez": 26, "eze": 26, "ezekiel": 26,
    "dan": 27, "dn": 27, "da": 27, "daniel": 27,
    # 28–39 Profetas Menores
    "hos": 28, "ho": 28, "hosea": 28,
    "joel": 29, "jl": 29, "jol": 29, "joe": 29,
    "amos": 30, "am": 30, "amo": 30,
    "obad": 31, "ob": 31, "oba": 31, "obadiah": 31,
    "jonah": 32, "jon": 32, "jnh": 32,
    "mic": 33, "mi": 33, "micah": 33,
    "nah": 34, "na": 34, "nam": 34, "nahum": 34,
    "hab": 35, "hb": 35, "habakkuk": 35,
    "zeph": 36, "zp": 36, "zep": 36, "zephaniah": 36,
    "hag": 37, "hg": 37, "haggai": 37,
    "zech": 38, "zc": 38, "zec": 38, "zechariah": 38,
    "mal": 39, "ml": 39, "malachi": 39,
}


def strip_ns(tag: str) -> str:
    if "}" in tag:
        return tag.split("}", 1)[1]
    return tag


def clean_ws(text: str) -> str:
    return re.sub(r"\s+", " ", str(text or "")).strip()


def strip_hebrew_diacritics(text: str) -> str:
    if not text:
        return ""
    cleaned = RE_HEBREW_DIACRITICS.sub("", str(text))
    cleaned = cleaned.replace("\u05BE", " ")  # maqaf -> espaço
    return clean_ws(cleaned)


def normalize_strong(raw: str) -> tuple[str, str]:
    """Normaliza código Strong hebraico em (H430, H0430) ou ('', '')."""
    s = str(raw or "").strip()
    if not s:
        return ("", "")
    m = RE_STRONG_NUM.search(s)
    if not m:
        return ("", "")
    num = int(m.group(1))
    if num <= 0 or num > 9999:
        return ("", "")
    return (f"H{num}", f"H{num:04d}")


def parse_ot_bcv(raw: str) -> tuple[int, int, int] | None:
    """Converte referência do AT (ex.: 'Gen.1.1', 'Ex 3:14', 'Ps 23:1') em (book, chapter, verse)."""
    s = str(raw or "").strip()
    if not s:
        return None
    m = RE_REF_BOOK_CV.search(s)
    if not m:
        return None
    book_key = re.sub(r"[^a-z0-9]+", "", m.group(1).lower())
    bnum = OT_BOOK_ALIASES.get(book_key)
    if not bnum:
        return None
    cnum = int(m.group(2))
    vnum = int(m.group(3))
    if cnum <= 0 or cnum > 150 or vnum <= 0 or vnum > 176:
        return None
    return (bnum, cnum, vnum)


def get_attr(att: dict, *names: str) -> str:
    for name in names:
        val = att.get(name)
        if val is not None and str(val).strip() != "":
            return str(val).strip()
    return ""


def init_sqlite_schema(conn: sqlite3.Connection) -> None:
    cur = conn.cursor()
    cur.executescript(
        """
        PRAGMA journal_mode = OFF;
        PRAGMA synchronous = OFF;
        PRAGMA temp_store = MEMORY;

        DROP TABLE IF EXISTS source_meta;
        DROP TABLE IF EXISTS strong_entries;
        DROP TABLE IF EXISTS bdb_entries;
        DROP TABLE IF EXISTS lexical_index;
        DROP TABLE IF EXISTS bdb_verse_refs;
        DROP TABLE IF EXISTS bdb_verses;

        CREATE TABLE source_meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE strong_entries (
            strong_id TEXT PRIMARY KEY,
            strong_pad TEXT NOT NULL,
            lang TEXT NOT NULL DEFAULT 'heb',
            lemma_heb TEXT NOT NULL DEFAULT '',
            lemma_plain TEXT NOT NULL DEFAULT '',
            xlit TEXT NOT NULL DEFAULT '',
            pron TEXT NOT NULL DEFAULT '',
            pos TEXT NOT NULL DEFAULT '',
            source_note TEXT NOT NULL DEFAULT '',
            meaning TEXT NOT NULL DEFAULT '',
            usage TEXT NOT NULL DEFAULT '',
            bdb_id TEXT NOT NULL DEFAULT '',
            root_strongs TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE bdb_entries (
            bdb_id TEXT PRIMARY KEY,
            entry_type TEXT NOT NULL DEFAULT '',
            family_key TEXT NOT NULL DEFAULT '',
            lang TEXT NOT NULL DEFAULT 'heb',
            lemma_heb TEXT NOT NULL DEFAULT '',
            lemma_plain TEXT NOT NULL DEFAULT '',
            pos TEXT NOT NULL DEFAULT '',
            root_bdb_id TEXT NOT NULL DEFAULT '',
            root_heb TEXT NOT NULL DEFAULT '',
            strong_ids TEXT NOT NULL DEFAULT '',
            twot TEXT NOT NULL DEFAULT '',
            short_def TEXT NOT NULL DEFAULT '',
            full_text TEXT NOT NULL DEFAULT '',
            refs_count INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE lexical_index (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            entry_id TEXT NOT NULL DEFAULT '',
            strong_id TEXT NOT NULL DEFAULT '',
            strong_pad TEXT NOT NULL DEFAULT '',
            bdb_id TEXT NOT NULL DEFAULT '',
            twot TEXT NOT NULL DEFAULT '',
            lang TEXT NOT NULL DEFAULT 'heb',
            lemma_heb TEXT NOT NULL DEFAULT '',
            lemma_plain TEXT NOT NULL DEFAULT '',
            pos TEXT NOT NULL DEFAULT '',
            gloss_en TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE bdb_verse_refs (
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            bdb_id TEXT NOT NULL,
            strong_id TEXT NOT NULL DEFAULT '',
            lemma_heb TEXT NOT NULL DEFAULT '',
            PRIMARY KEY (book, chapter, verse, bdb_id)
        );

        CREATE TABLE bdb_verses (
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            entries_count INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (book, chapter, verse)
        );
        """
    )
    conn.commit()


def create_indexes(conn: sqlite3.Connection) -> None:
    cur = conn.cursor()
    cur.executescript(
        """
        CREATE INDEX idx_strong_pad ON strong_entries (strong_pad);
        CREATE INDEX idx_strong_plain ON strong_entries (lemma_plain);
        CREATE INDEX idx_strong_bdb ON strong_entries (bdb_id);

        CREATE INDEX idx_bdb_plain ON bdb_entries (lemma_plain);
        CREATE INDEX idx_bdb_family ON bdb_entries (family_key);
        CREATE INDEX idx_bdb_root ON bdb_entries (root_bdb_id);

        CREATE INDEX idx_lex_strong ON lexical_index (strong_id);
        CREATE INDEX idx_lex_strong_pad ON lexical_index (strong_pad);
        CREATE INDEX idx_lex_bdb ON lexical_index (bdb_id);
        CREATE INDEX idx_lex_plain ON lexical_index (lemma_plain);

        CREATE INDEX idx_bdb_vrefs_bcv ON bdb_verse_refs (book, chapter, verse);
        CREATE INDEX idx_bdb_vrefs_bdb ON bdb_verse_refs (bdb_id);
        CREATE INDEX idx_bdb_verses_bc ON bdb_verses (book, chapter);
        """
    )
    conn.commit()


def audit_xml_file(path: Path, repo_dir: Path) -> None:
    try:
        tree = ET.parse(path)
        root = tree.getroot()
        tags = Counter(strip_ns(el.tag) for el in root.iter())
        print(
            f"[OpenScriptures] AUDITORIA {path.relative_to(repo_dir)} -> "
            f"root=<{strip_ns(root.tag)}> | tags={tags.most_common(15)}"
        )
    except Exception as exc:
        print(f"[OpenScriptures] AUDITORIA erro em {path.name}: {exc}")


def find_xml_by_name(xml_files: list[Path], target_lower: str) -> Path | None:
    for p in xml_files:
        if p.name.lower() == target_lower:
            return p
    for p in xml_files:
        if target_lower.replace(".xml", "") in p.stem.lower():
            return p
    return None


def render_inline_text(el: ET.Element) -> str:
    """Extrai texto legível de um elemento XML preservando espaços entre filhos."""
    parts = []
    if el.text:
        parts.append(el.text)
    for child in el:
        ctag = strip_ns(child.tag).lower()
        ctext = render_inline_text(child)
        if ctag == "w":
            src = get_attr(child.attrib, "src")
            if src and ctext:
                parts.append(f"{ctext} ({src})")
            elif src:
                parts.append(src)
            elif ctext:
                parts.append(ctext)
        elif ctag == "sense":
            num = get_attr(child.attrib, "n", "id")
            prefix = f"\n{num}. " if num else "\n• "
            parts.append(prefix + ctext)
        elif ctag == "p":
            parts.append("\n" + ctext)
        elif ctext:
            parts.append(ctext)
        if child.tail:
            parts.append(child.tail)
    raw = "".join(parts)
    # Normaliza espaços preservando quebras de linha de sentidos
    lines = [re.sub(r"[ \t]+", " ", ln).strip() for ln in raw.splitlines()]
    return "\n".join(ln for ln in lines if ln)


def parse_lexical_index(xml_path: Path) -> list[dict]:
    """Lê `LexicalIndex.xml` (conecta Strong, BDB, TWOT, lema e glosa curta)."""
    if not xml_path or not xml_path.exists():
        return []
    tree = ET.parse(xml_path)
    root = tree.getroot()
    rows = []

    def walk(el: ET.Element, cur_lang: str):
        tag = strip_ns(el.tag).lower()
        att = el.attrib
        lang_here = get_attr(att, XML_LANG_ATTR, "xml:lang", "lang") or cur_lang

        if tag == "entry":
            entry_id = get_attr(att, "id", XML_ID_ATTR)
            lemma_heb = ""
            pos = ""
            strong_id = ""
            strong_pad = ""
            bdb_id = ""
            twot = ""
            defs = []

            for sub in el.iter():
                stag = strip_ns(sub.tag).lower()
                satt = sub.attrib
                if stag == "w" and not lemma_heb:
                    lemma_heb = clean_ws("".join(sub.itertext()))
                    pos = get_attr(satt, "pos") or pos
                    w_lang = get_attr(satt, XML_LANG_ATTR, "xml:lang", "lang")
                    if w_lang:
                        lang_here = w_lang
                elif stag == "pos" and not pos:
                    pos = clean_ws("".join(sub.itertext()))
                elif stag == "xref":
                    s_raw = get_attr(satt, "strong", "aug")
                    if s_raw and not strong_id:
                        strong_id, strong_pad = normalize_strong(s_raw)
                    b_raw = get_attr(satt, "bdb")
                    if b_raw and not bdb_id:
                        bdb_id = b_raw
                    t_raw = get_attr(satt, "twot")
                    if t_raw and not twot:
                        twot = t_raw
                elif stag == "def":
                    d_txt = clean_ws("".join(sub.itertext()))
                    if d_txt and d_txt not in defs:
                        defs.append(d_txt)

            # Fallback caso Strong esteja no próprio atributo do entry
            if not strong_id:
                s_fallback = get_attr(att, "strong")
                if s_fallback:
                    strong_id, strong_pad = normalize_strong(s_fallback)

            if lemma_heb or strong_id or bdb_id:
                rows.append({
                    "entry_id": entry_id,
                    "strong_id": strong_id,
                    "strong_pad": strong_pad,
                    "bdb_id": bdb_id,
                    "twot": twot,
                    "lang": lang_here or "heb",
                    "lemma_heb": lemma_heb,
                    "lemma_plain": strip_hebrew_diacritics(lemma_heb),
                    "pos": pos,
                    "gloss_en": "; ".join(defs[:4]),
                })
            return

        for child in el:
            walk(child, lang_here)

    walk(root, "heb")
    return rows


def parse_hebrew_strong(xml_path: Path) -> dict[str, dict]:
    """Lê `HebrewStrong.xml` (verbetes Strong H1..H8674)."""
    if not xml_path or not xml_path.exists():
        return {}
    tree = ET.parse(xml_path)
    root = tree.getroot()
    entries: dict[str, dict] = {}

    for el in root.iter():
        if strip_ns(el.tag).lower() != "entry":
            continue
        raw_id = get_attr(el.attrib, "id", XML_ID_ATTR)
        strong_id, strong_pad = normalize_strong(raw_id)
        if not strong_id:
            continue

        lang = "heb"
        lemma_heb = ""
        xlit = ""
        pron = ""
        pos = ""
        source_note = ""
        meaning = ""
        usage = ""
        root_strongs = []

        for child in el:
            ctag = strip_ns(child.tag).lower()
            catt = child.attrib
            if ctag == "w" and not lemma_heb:
                lemma_heb = clean_ws("".join(child.itertext()))
                xlit = get_attr(catt, "xlit", "translit")
                pron = get_attr(catt, "pron")
                pos = get_attr(catt, "pos")
                lang = get_attr(catt, XML_LANG_ATTR, "xml:lang", "lang") or lang
            elif ctag == "source":
                source_note = clean_ws(render_inline_text(child))
                for w_sub in child.iter():
                    if strip_ns(w_sub.tag).lower() == "w":
                        rs_raw = get_attr(w_sub.attrib, "src")
                        rs_id, _ = normalize_strong(rs_raw)
                        if rs_id and rs_id != strong_id and rs_id not in root_strongs:
                            root_strongs.append(rs_id)
            elif ctag == "meaning":
                meaning = clean_ws(render_inline_text(child))
            elif ctag == "usage":
                usage = clean_ws(render_inline_text(child))

        entries[strong_id] = {
            "strong_id": strong_id,
            "strong_pad": strong_pad,
            "lang": lang,
            "lemma_heb": lemma_heb,
            "lemma_plain": strip_hebrew_diacritics(lemma_heb),
            "xlit": xlit,
            "pron": pron,
            "pos": pos,
            "source_note": source_note,
            "meaning": meaning,
            "usage": usage,
            "bdb_id": "",
            "root_strongs": " ".join(root_strongs),
        }

    return entries


def extract_bdb_refs(el: ET.Element) -> list[tuple[int, int, int]]:
    """Extrai referências bíblicas do AT citadas dentro de um verbete BDB."""
    found = []
    seen = set()

    for sub in el.iter():
        if strip_ns(sub.tag).lower() != "ref":
            continue
        att = sub.attrib
        candidates = [
            get_attr(att, "r", "osisRef", "ref"),
            clean_ws("".join(sub.itertext())),
        ]
        b_attr = get_attr(att, "b", "book")
        c_attr = get_attr(att, "c", "ch", "chapter")
        v_attr = get_attr(att, "v", "vs", "verse")
        if b_attr and c_attr and v_attr:
            candidates.insert(0, f"{b_attr}.{c_attr}.{v_attr}")

        for cand in candidates:
            parsed = parse_ot_bcv(cand)
            if parsed and parsed not in seen:
                seen.add(parsed)
                found.append(parsed)
                break

    return found


def parse_bdb(xml_path: Path) -> tuple[list[dict], dict[str, list[tuple[int, int, int]]]]:
    """Lê `BrownDriverBriggs.xml` preservando famílias de raízes, sentidos e referências bíblicas."""
    if not xml_path or not xml_path.exists():
        return ([], {})
    tree = ET.parse(xml_path)
    root = tree.getroot()

    entries = []
    refs_by_bdb: dict[str, list[tuple[int, int, int]]] = {}

    def walk(el: ET.Element, cur_lang: str):
        tag = strip_ns(el.tag).lower()
        att = el.attrib
        lang_here = get_attr(att, XML_LANG_ATTR, "xml:lang", "lang") or cur_lang

        if tag == "part":
            part_id = get_attr(att, "id").lower()
            title = get_attr(att, "title").lower()
            if "aram" in title or part_id.startswith("z") or "arc" in lang_here.lower():
                lang_here = "arc"

        if tag == "entry":
            bdb_id = get_attr(att, "id", XML_ID_ATTR)
            if not bdb_id:
                return
            entry_type = get_attr(att, "type", "mod")
            id_parts = bdb_id.split(".")
            family_key = ".".join(id_parts[:2]) if len(id_parts) >= 2 else bdb_id

            lemma_heb = ""
            pos = ""
            defs = []
            for sub in el.iter():
                stag = strip_ns(sub.tag).lower()
                if stag == "w" and not lemma_heb:
                    w_txt = clean_ws("".join(sub.itertext()))
                    if w_txt:
                        lemma_heb = w_txt
                elif stag == "pos" and not pos:
                    pos = clean_ws("".join(sub.itertext()))
                elif stag == "def":
                    d_txt = clean_ws("".join(sub.itertext()))
                    if d_txt and d_txt not in defs:
                        defs.append(d_txt)

            full_text = render_inline_text(el)
            short_def = "; ".join(defs[:5])
            if not short_def and full_text:
                first_line = full_text.splitlines()[0]
                short_def = first_line[:180]

            refs = extract_bdb_refs(el)
            if refs:
                refs_by_bdb[bdb_id] = refs

            entries.append({
                "bdb_id": bdb_id,
                "entry_type": entry_type,
                "family_key": family_key,
                "lang": "arc" if "arc" in lang_here.lower() else "heb",
                "lemma_heb": lemma_heb,
                "lemma_plain": strip_hebrew_diacritics(lemma_heb),
                "pos": pos,
                "root_bdb_id": "",
                "root_heb": "",
                "strong_ids": "",
                "twot": "",
                "short_def": short_def,
                "full_text": full_text,
                "refs_count": len(refs),
            })
            return

        for child in el:
            walk(child, lang_here)

    walk(root, "heb")
    return (entries, refs_by_bdb)


def build_database(repo_dir: Path, output_db: Path, repo_url: str) -> None:
    xml_files = [
        p for p in sorted(repo_dir.rglob("*.xml"))
        if not any(part in IGNORED_DIRS for part in p.parts)
    ]
    print(f"[OpenScriptures] Arquivos XML encontrados ({len(xml_files)}): {[str(p.relative_to(repo_dir)) for p in xml_files]}")

    strong_xml = find_xml_by_name(xml_files, "hebrewstrong.xml")
    bdb_xml = find_xml_by_name(xml_files, "browndriverbriggs.xml")
    index_xml = find_xml_by_name(xml_files, "lexicalindex.xml")

    for p in (strong_xml, bdb_xml, index_xml):
        if p:
            audit_xml_file(p, repo_dir)

    print("[OpenScriptures] Lendo LexicalIndex.xml...")
    lex_rows = parse_lexical_index(index_xml)

    print("[OpenScriptures] Lendo HebrewStrong.xml...")
    strong_map = parse_hebrew_strong(strong_xml)

    print("[OpenScriptures] Lendo BrownDriverBriggs.xml...")
    bdb_entries, refs_by_bdb = parse_bdb(bdb_xml)

    # Cruzamento: LexicalIndex -> bdb_id <-> strong_id e TWOT
    bdb_to_strongs: dict[str, list[str]] = {}
    bdb_to_twot: dict[str, str] = {}
    strong_to_bdb: dict[str, str] = {}

    for row in lex_rows:
        bid = row["bdb_id"]
        sid = row["strong_id"]
        if bid and sid:
            lst = bdb_to_strongs.setdefault(bid, [])
            if sid not in lst:
                lst.append(sid)
            if sid not in strong_to_bdb:
                strong_to_bdb[sid] = bid
        if bid and row["twot"] and bid not in bdb_to_twot:
            bdb_to_twot[bid] = row["twot"]

    # Enriquecer Strong com bdb_id
    for sid, sdata in strong_map.items():
        if sid in strong_to_bdb:
            sdata["bdb_id"] = strong_to_bdb[sid]

    # Mapear raiz de cada família BDB (ex.: `a.aa` -> primeiro entry marcado como `root` ou sufixo `.aa`)
    family_root: dict[str, tuple[str, str]] = {}
    for ent in bdb_entries:
        fam = ent["family_key"]
        is_root = (
            ent["entry_type"].lower() in ("root", "r")
            or ent["bdb_id"].endswith(".aa")
            or ent["bdb_id"] == fam
        )
        if is_root and fam not in family_root:
            family_root[fam] = (ent["bdb_id"], ent["lemma_heb"])

    # Fallback: primeiro verbete da família caso nenhum tenha `type="root"` explícito
    for ent in bdb_entries:
        fam = ent["family_key"]
        if fam not in family_root:
            family_root[fam] = (ent["bdb_id"], ent["lemma_heb"])

    roots_count = 0
    for ent in bdb_entries:
        bid = ent["bdb_id"]
        fam = ent["family_key"]
        r_id, r_heb = family_root.get(fam, ("", ""))
        ent["root_bdb_id"] = r_id
        ent["root_heb"] = r_heb
        if r_id == bid:
            roots_count += 1
        s_list = bdb_to_strongs.get(bid, [])
        ent["strong_ids"] = " ".join(s_list)
        ent["twot"] = bdb_to_twot.get(bid, "")

    if output_db.exists():
        output_db.unlink()
    output_db.parent.mkdir(parents=True, exist_ok=True)

    conn = sqlite3.connect(str(output_db))
    init_sqlite_schema(conn)
    cur = conn.cursor()

    cur.executemany(
        """
        INSERT INTO strong_entries (
            strong_id, strong_pad, lang, lemma_heb, lemma_plain, xlit, pron,
            pos, source_note, meaning, usage, bdb_id, root_strongs
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        [
            (
                s["strong_id"], s["strong_pad"], s["lang"], s["lemma_heb"], s["lemma_plain"],
                s["xlit"], s["pron"], s["pos"], s["source_note"], s["meaning"],
                s["usage"], s["bdb_id"], s["root_strongs"],
            )
            for s in strong_map.values()
        ],
    )

    cur.executemany(
        """
        INSERT INTO bdb_entries (
            bdb_id, entry_type, family_key, lang, lemma_heb, lemma_plain, pos,
            root_bdb_id, root_heb, strong_ids, twot, short_def, full_text, refs_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        [
            (
                e["bdb_id"], e["entry_type"], e["family_key"], e["lang"], e["lemma_heb"],
                e["lemma_plain"], e["pos"], e["root_bdb_id"], e["root_heb"],
                e["strong_ids"], e["twot"], e["short_def"], e["full_text"], e["refs_count"],
            )
            for e in bdb_entries
        ],
    )

    cur.executemany(
        """
        INSERT INTO lexical_index (
            entry_id, strong_id, strong_pad, bdb_id, twot, lang,
            lemma_heb, lemma_plain, pos, gloss_en
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        [
            (
                r["entry_id"], r["strong_id"], r["strong_pad"], r["bdb_id"], r["twot"],
                r["lang"], r["lemma_heb"], r["lemma_plain"], r["pos"], r["gloss_en"],
            )
            for r in lex_rows
        ],
    )

    # Inserir índice invertido de versículos citados no BDB
    bdb_meta_lookup = {e["bdb_id"]: (e["strong_ids"].split(" ")[0] if e["strong_ids"] else "", e["lemma_heb"]) for e in bdb_entries}
    verse_ref_rows = []
    verse_counts: dict[tuple[int, int, int], int] = {}
    seen_vref = set()

    for bid, ref_list in refs_by_bdb.items():
        first_strong, lem = bdb_meta_lookup.get(bid, ("", ""))
        for (bnum, cnum, vnum) in ref_list:
            key = (bnum, cnum, vnum, bid)
            if key in seen_vref:
                continue
            seen_vref.add(key)
            verse_ref_rows.append((bnum, cnum, vnum, bid, first_strong, lem))
            bcv = (bnum, cnum, vnum)
            verse_counts[bcv] = verse_counts.get(bcv, 0) + 1

    cur.executemany(
        """
        INSERT INTO bdb_verse_refs (book, chapter, verse, bdb_id, strong_id, lemma_heb)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        verse_ref_rows,
    )

    cur.executemany(
        """
        INSERT INTO bdb_verses (book, chapter, verse, entries_count)
        VALUES (?, ?, ?, ?)
        """,
        [(b, c, v, cnt) for (b, c, v), cnt in sorted(verse_counts.items())],
    )

    create_indexes(conn)

    total_lex_items = len(strong_map) + len(bdb_entries)
    meta_rows = [
        ("project_id", "openscriptures_hebrew_lexicon"),
        ("display_name", "Open Scriptures (BDB Raízes AT)"),
        ("author", "Open Scriptures (Brown-Driver-Briggs & Strong)"),
        ("license", "CC BY 4.0 / Domínio Público (BDB)"),
        ("repo_url", repo_url),
        ("edition", "OpenScriptures HebrewLexicon (BDB + Strong + LexicalIndex)"),
        ("language", "hbo"),
        ("testament", "OT"),
        ("schema_version", "1"),
        ("built_at", datetime.datetime.now(datetime.timezone.utc).isoformat()),
        ("books_count", "39"),
        ("verses_count", str(len(verse_counts))),
        ("tokens_count", str(total_lex_items)),
        ("strongs_count", str(len(strong_map))),
        ("bdb_entries_count", str(len(bdb_entries))),
        ("roots_count", str(roots_count)),
        ("index_count", str(len(lex_rows))),
        ("verse_links_count", str(len(verse_ref_rows))),
    ]
    cur.executemany("INSERT INTO source_meta (key, value) VALUES (?, ?)", meta_rows)
    conn.commit()
    cur.execute("VACUUM")
    conn.close()

    size_mb = output_db.stat().st_size / (1024 * 1024)
    print(
        f"[OpenScriptures] Concluído com sucesso: {output_db} ({size_mb:.2f} MB | "
        f"Strongs={len(strong_map)}, BDB={len(bdb_entries)}, Raízes={roots_count}, "
        f"LexicalIndex={len(lex_rows)}, Versículos citados={len(verse_counts)}, Vínculos={len(verse_ref_rows)})"
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Compila OpenScriptures HebrewLexicon (BDB + Strong) em SQLite isolado.")
    parser.add_argument("--repo-dir", required=True, help="Caminho do clone local de openscriptures/HebrewLexicon")
    parser.add_argument("--output", required=True, help="Caminho de saída do arquivo hebrew_lexicon.db")
    parser.add_argument("--repo-url", default="https://github.com/openscriptures/HebrewLexicon", help="URL oficial do repositório")
    args = parser.parse_args()
    build_database(Path(args.repo_dir).resolve(), Path(args.output).resolve(), args.repo_url)


if __name__ == "__main__":
    main()

# FIM build_openscriptures_hebrew_lexicon.py

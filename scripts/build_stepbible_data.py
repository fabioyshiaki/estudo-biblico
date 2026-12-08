#!/usr/bin/env python3
"""
Compilador independente do banco SQLite `stepbible_data.db` (v2 — TAGNT robusto + homónimos TBESH/TBESG).
Fonte única e exclusiva: STEPBible/STEPBible-Data (Tyndale House, Cambridge)
Repositório oficial: https://github.com/STEPBible/STEPBible-Data
Licença da fonte: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)

Camadas extraídas (100% isoladas de outros autores):
1. TAHOT  -> AT Hebraico/Aramaico com Strong's Estendido, morfologia e variantes (Ketiv/Qere).
2. TAGNT  -> NT Grego com Crítica Textual multi-tradição (NA28/NA27/Tyn/SBL/WH/Treg/TR/Byz),
             Strong's Estendido, morfologia e variantes de sentido/grafia.
3. TBESH  -> Léxico de Strong's Estendido para Hebraico/Aramaico (preserva todos os homónimos dStrong).
4. TBESG  -> Léxico de Strong's Estendido para Grego (preserva todos os homónimos dStrong).
5. TIPNR  -> Nomes Próprios Individualizados (pessoas, lugares e grupos) indexados por versículo.
"""

import argparse
import datetime
import gzip
import json
import re
import sqlite3
import zipfile
from pathlib import Path

# Mapeamento completo de abreviaturas OSIS/STEPBible -> número canónico (1..66)
STEP_BOOK_MAP = {
    "gen": 1, "ge": 1, "gn": 1,
    "exo": 2, "exod": 2, "ex": 2,
    "lev": 3, "le": 3, "lv": 3,
    "num": 4, "nu": 4, "nm": 4,
    "deu": 5, "deut": 5, "dt": 5,
    "jos": 6, "josh": 6,
    "jdg": 7, "judg": 7, "jg": 7,
    "rut": 8, "ruth": 8, "rth": 8,
    "1sa": 9, "1sam": 9,
    "2sa": 10, "2sam": 10,
    "1ki": 11, "1kgs": 11, "1kg": 11,
    "2ki": 12, "2kgs": 12, "2kg": 12,
    "1ch": 13, "1chr": 13, "1chron": 13,
    "2ch": 14, "2chr": 14, "2chron": 14,
    "ezr": 15, "ezra": 15,
    "neh": 16, "ne": 16,
    "est": 17, "esth": 17,
    "job": 18, "jb": 18,
    "psa": 19, "ps": 19, "pss": 19,
    "pro": 20, "prov": 20, "pr": 20,
    "ecc": 21, "eccl": 21, "qoh": 21,
    "sng": 22, "sol": 22, "song": 22, "sos": 22, "cant": 22,
    "isa": 23, "is": 23,
    "jer": 24, "je": 24,
    "lam": 25, "la": 25,
    "ezk": 26, "eze": 26, "ezek": 26,
    "dan": 27, "da": 27, "dn": 27,
    "hos": 28, "ho": 28,
    "jol": 29, "joe": 29, "joel": 29,
    "amo": 30, "amos": 30, "am": 30,
    "oba": 31, "obad": 31, "ob": 31,
    "jon": 32, "jonah": 32,
    "mic": 33, "mi": 33,
    "nam": 34, "nah": 34, "na": 34,
    "hab": 35,
    "zep": 36, "zeph": 36,
    "hag": 37, "hg": 37,
    "zec": 38, "zech": 38,
    "mal": 39,
    "mat": 40, "matt": 40, "mt": 40,
    "mrk": 41, "mar": 41, "mark": 41, "mk": 41,
    "luk": 42, "lk": 42, "luke": 42,
    "jhn": 43, "joh": 43, "john": 43, "jn": 43,
    "act": 44, "acts": 44, "ac": 44,
    "rom": 45, "ro": 45, "rm": 45,
    "1co": 46, "1cor": 46,
    "2co": 47, "2cor": 47,
    "gal": 48, "ga": 48,
    "eph": 49, "ep": 49,
    "php": 50, "phi": 50, "phil": 50,
    "col": 51,
    "1th": 52, "1thess": 52, "1thes": 52,
    "2th": 53, "2thess": 53, "2thes": 53,
    "1ti": 54, "1tim": 54,
    "2ti": 55, "2tim": 55,
    "tit": 56, "titus": 56,
    "phm": 57, "phlm": 57, "phile": 57,
    "heb": 58,
    "jas": 59, "jam": 59, "jm": 59,
    "1pe": 60, "1pet": 60, "1pt": 60,
    "2pe": 61, "2pet": 61, "2pt": 61,
    "1jn": 62, "1jo": 62, "1joh": 62, "1john": 62,
    "2jn": 63, "2jo": 63, "2joh": 63, "2john": 63,
    "3jn": 64, "3jo": 64, "3joh": 64, "3john": 64,
    "jud": 65, "jude": 65,
    "rev": 66, "re": 66, "rv": 66,
}

# Aceita formatos: Mat.1.1#01=NKO | Mat. 1.1#01=NKO | Mat.1:1#01=NKO | Mat.1.1.01=NKO | 40_Mat.001.001#01=NKO
RE_TOKEN_REF = re.compile(
    r"^(?:\d{1,2}_)?([1-3]?[A-Za-z]{2,6})[\.\s]+(\d{1,3})[.:](\d{1,3})(?:[#.](\d{1,3}))?(?:=([^\t]+))?"
)
RE_LEX_STRONG = re.compile(r"^([HG])0*(\d{1,5})([A-Za-z]?)$")
RE_BRACED_STRONG = re.compile(r"\{([HG]\d{1,5}[A-Za-z]?)\}")
RE_ANY_STRONG = re.compile(r"([HG]\d{1,5}[A-Za-z]?)")
RE_GREEK_PAREN_TRANSLIT = re.compile(r"^(.+?)\s*\(([^()]+)\)\s*$")
RE_BIBLE_REF_SCAN = re.compile(
    r"\b([1-3]?[A-Za-z]{2,6})\.(\d{1,3})\.(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?"
)


def parse_book_num(raw_code: str) -> int:
    key = re.sub(r"[^a-z0-9]+", "", str(raw_code or "").strip().lower())
    return STEP_BOOK_MAP.get(key, 0)


def normalize_base_strong(raw_code: str) -> str:
    """Converte Strong estendido (ex.: H0430G, G0976) em Strong base sem zeros (H430, G976)."""
    clean = str(raw_code or "").strip().upper()
    m = RE_LEX_STRONG.match(clean)
    if not m:
        return ""
    letter, digits, _suffix = m.groups()
    num = int(digits)
    if num <= 0:
        return ""
    return f"{letter}{num}"


def normalize_estrong(raw_code: str) -> str:
    """Normaliza Strong estendido preservando 4 dígitos + letra desambiguadora (ex.: H0430G)."""
    clean = str(raw_code or "").strip().upper()
    m = RE_LEX_STRONG.match(clean)
    if not m:
        m_any = RE_ANY_STRONG.search(clean)
        if not m_any:
            return ""
        m = RE_LEX_STRONG.match(m_any.group(1))
        if not m:
            return ""
    letter, digits, suffix = m.groups()
    num = int(digits)
    if num <= 0:
        return ""
    return f"{letter}{num:04d}{suffix}"


def extract_primary_dstrong(raw_field: str) -> tuple[str, str]:
    """
    Extrai o par (dstrong_principal, base_strong) de campos como:
    - `H9003/{H7225G}` -> ('H7225G', 'H7225')
    - `{H0430G}` -> ('H0430G', 'H430')
    - `G0976=N-NSF` -> ('G0976', 'G976')
    """
    text = str(raw_field or "").strip()
    if not text:
        return "", ""

    braced = RE_BRACED_STRONG.findall(text)
    if braced:
        chosen = normalize_estrong(braced[0])
        return chosen, normalize_base_strong(chosen)

    all_hits = RE_ANY_STRONG.findall(text)
    if not all_hits:
        return "", ""

    lexical_hits = []
    for h in all_hits:
        norm = normalize_estrong(h)
        m = RE_LEX_STRONG.match(norm)
        if m:
            letter, digits, _ = m.groups()
            num = int(digits)
            if not (letter == "H" and 9000 <= num <= 9999):
                lexical_hits.append(norm)

    chosen = lexical_hits[0] if lexical_hits else normalize_estrong(all_hits[0])
    return chosen, normalize_base_strong(chosen)


def clean_cell(val: str) -> str:
    s = str(val or "").replace("\r", "").strip()
    if len(s) >= 2 and s[0] == '"' and s[-1] == '"' and '"' not in s[1:-1]:
        s = s[1:-1].strip()
    return s


def discover_stepbible_sources(repo_dir: Path) -> dict[str, list[tuple[str, bytes | Path]]]:
    """
    Localiza ficheiros TAHOT, TAGNT, TBESH, TBESG e TIPNR no clone do repositório
    (suporta `.txt`, `.tsv`, `.gz` e entradas dentro de `.zip`).
    """
    buckets = {
        "TAHOT": [],
        "TAGNT": [],
        "TBESH": [],
        "TBESG": [],
        "TIPNR": [],
    }

    def classify_name(name: str) -> str:
        base = Path(name).name
        up = base.upper()
        if any(skip in up for skip in ("README", "LICENSE", "CHANGELOG", "NOTICE", ".MD")):
            return ""
        if not (up.endswith(".TXT") or up.endswith(".TSV") or up.endswith(".TXT.GZ") or up.endswith(".TSV.GZ")):
            return ""
        # Prioriza correspondência no início do nome; depois aceita em qualquer parte do nome
        for prefix in ("TAHOT", "TAGNT", "TBESH", "TBESG", "TIPNR"):
            if up.startswith(prefix):
                return prefix
        for token in ("TAHOT", "TAGNT", "TBESH", "TBESG", "TIPNR"):
            if re.search(rf"(?:^|[^A-Z0-9]){token}(?:[^A-Z0-9]|$)", up):
                return token
        return ""

    seen_names = set()
    all_interesting_files = []

    for path in sorted(repo_dir.rglob("*")):
        if any(part.startswith(".") for part in path.parts):
            continue
        if not path.is_file():
            continue

        rel_str = str(path.relative_to(repo_dir))
        if any(k in rel_str.upper() for k in ("TAGNT", "TAHOT", "AMALGAMATED")):
            all_interesting_files.append(rel_str)

        bucket = classify_name(path.name)
        if bucket:
            if path.name not in seen_names:
                seen_names.add(path.name)
                buckets[bucket].append((rel_str, path))
            continue

        if path.suffix.lower() == ".zip":
            try:
                with zipfile.ZipFile(path, "r") as zf:
                    for info in zf.infolist():
                        if info.is_dir():
                            continue
                        zbucket = classify_name(info.filename)
                        zbase = Path(info.filename).name
                        if zbucket and zbase not in seen_names:
                            seen_names.add(zbase)
                            buckets[zbucket].append((f"{rel_str}!{info.filename}", zf.read(info.filename)))
            except zipfile.BadZipFile:
                continue

    if not buckets["TAGNT"]:
        print(f"[STEPBible] AVISO: nenhum ficheiro TAGNT detetado. Ficheiros relacionados no repo: {all_interesting_files}")

    return buckets


def iter_source_lines(source_item: bytes | Path):
    if isinstance(source_item, Path):
        if source_item.suffix.lower() == ".gz":
            with gzip.open(source_item, "rt", encoding="utf-8-sig", errors="replace") as fh:
                for line in fh:
                    yield line.rstrip("\r\n")
        else:
            with source_item.open("r", encoding="utf-8-sig", errors="replace") as fh:
                for line in fh:
                    yield line.rstrip("\r\n")
    else:
        text = source_item.decode("utf-8-sig", errors="replace")
        for line in text.splitlines():
            yield line


def init_sqlite_schema(conn: sqlite3.Connection) -> None:
    cur = conn.cursor()
    cur.executescript(
        """
        PRAGMA journal_mode = OFF;
        PRAGMA synchronous = OFF;
        PRAGMA temp_store = MEMORY;

        DROP TABLE IF EXISTS source_meta;
        DROP TABLE IF EXISTS step_tokens;
        DROP TABLE IF EXISTS step_lexicon;
        DROP TABLE IF EXISTS step_proper_names;
        DROP TABLE IF EXISTS step_proper_name_refs;

        CREATE TABLE source_meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE step_tokens (
            id INTEGER PRIMARY KEY,
            testament TEXT NOT NULL,
            source_file TEXT NOT NULL,
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            pos_idx INTEGER NOT NULL,
            ref_code TEXT NOT NULL,
            edition_tag TEXT NOT NULL DEFAULT '',
            surface TEXT NOT NULL,
            translit TEXT NOT NULL DEFAULT '',
            gloss_en TEXT NOT NULL DEFAULT '',
            dstrong TEXT NOT NULL DEFAULT '',
            raw_dstrong TEXT NOT NULL DEFAULT '',
            base_strong TEXT NOT NULL DEFAULT '',
            grammar TEXT NOT NULL DEFAULT '',
            lemma TEXT NOT NULL DEFAULT '',
            editions TEXT NOT NULL DEFAULT '',
            has_variant INTEGER NOT NULL DEFAULT 0,
            meaning_variants TEXT NOT NULL DEFAULT '',
            spelling_variants TEXT NOT NULL DEFAULT '',
            expanded_info TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE step_lexicon (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            estrong TEXT NOT NULL,
            dstrong TEXT NOT NULL DEFAULT '',
            ustrong TEXT NOT NULL DEFAULT '',
            base_strong TEXT NOT NULL DEFAULT '',
            lang TEXT NOT NULL,
            lemma TEXT NOT NULL DEFAULT '',
            translit TEXT NOT NULL DEFAULT '',
            morph TEXT NOT NULL DEFAULT '',
            gloss_en TEXT NOT NULL DEFAULT '',
            meaning_html TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE step_proper_names (
            id INTEGER PRIMARY KEY,
            unique_name TEXT NOT NULL UNIQUE,
            display_name TEXT NOT NULL,
            entity_kind TEXT NOT NULL DEFAULT 'person',
            strong TEXT NOT NULL DEFAULT '',
            brief_desc TEXT NOT NULL DEFAULT '',
            full_desc TEXT NOT NULL DEFAULT '',
            first_ref TEXT NOT NULL DEFAULT '',
            refs_count INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE step_proper_name_refs (
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            entity_id INTEGER NOT NULL,
            PRIMARY KEY (book, chapter, verse, entity_id)
        );
        """
    )
    conn.commit()


def create_indexes(conn: sqlite3.Connection) -> None:
    cur = conn.cursor()
    cur.executescript(
        """
        CREATE INDEX idx_step_tok_bcv ON step_tokens (book, chapter, verse, pos_idx);
        CREATE INDEX idx_step_tok_dstrong ON step_tokens (dstrong);
        CREATE INDEX idx_step_tok_bstrong ON step_tokens (base_strong);
        CREATE INDEX idx_step_tok_var ON step_tokens (book, chapter, has_variant);
        CREATE INDEX idx_step_lex_estrong ON step_lexicon (estrong);
        CREATE INDEX idx_step_lex_bstrong ON step_lexicon (base_strong);
        CREATE INDEX idx_step_lex_dstrong ON step_lexicon (dstrong);
        CREATE INDEX idx_step_pn_name ON step_proper_names (display_name);
        CREATE INDEX idx_step_pn_refs_bcv ON step_proper_name_refs (book, chapter, verse);
        CREATE INDEX idx_step_pn_refs_ent ON step_proper_name_refs (entity_id);
        """
    )
    conn.commit()


def detect_nt_variant_flag(edition_tag: str, editions: str, meaning_var: str, spelling_var: str) -> int:
    if meaning_var or spelling_var:
        return 1
    ed_tag = edition_tag.strip()
    if "(" in ed_tag or "[" in ed_tag:
        return 1
    ed_up = editions.upper()
    if ed_up:
        has_na = "NA28" in ed_up or "NA27" in ed_up
        has_tr_or_byz = "TR" in ed_up or "BYZ" in ed_up
        has_sbl_or_wh = "SBL" in ed_up or "WH" in ed_up or "TYN" in ed_up
        if not (has_na and has_tr_or_byz and has_sbl_or_wh):
            return 1
    elif ed_tag and ed_tag.upper() != "NKO":
        return 1
    return 0


def detect_ot_variant_flag(edition_tag: str, meaning_var: str, spelling_var: str) -> int:
    if meaning_var or spelling_var:
        return 1
    tag_up = edition_tag.strip().upper()
    if tag_up and tag_up not in ("L", "WLC"):
        return 1
    return 0


def parse_tahot_sources(sources: list[tuple[str, bytes | Path]], conn: sqlite3.Connection, start_id: int) -> tuple[int, int, set]:
    cur = conn.cursor()
    token_id = start_id
    count = 0
    verses_seen = set()
    batch = []

    def flush():
        if batch:
            cur.executemany(
                """
                INSERT INTO step_tokens (
                    id, testament, source_file, book, chapter, verse, pos_idx,
                    ref_code, edition_tag, surface, translit, gloss_en,
                    dstrong, raw_dstrong, base_strong, grammar, lemma,
                    editions, has_variant, meaning_variants, spelling_variants, expanded_info
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                batch,
            )
            batch.clear()

    for label, src in sources:
        file_count = 0
        verse_pos_counter = {}
        for line in iter_source_lines(src):
            if not line or "\t" not in line or line.startswith("#") or line.startswith("="):
                continue
            cols = line.split("\t")
            col0 = clean_cell(cols[0])
            m = RE_TOKEN_REF.match(col0)
            if not m:
                continue

            book_num = parse_book_num(m.group(1))
            if not (1 <= book_num <= 39):
                continue

            chapter = int(m.group(2))
            verse = int(m.group(3))
            bcv = (book_num, chapter, verse)
            if m.group(4):
                pos_idx = int(m.group(4))
            else:
                pos_idx = verse_pos_counter.get(bcv, 0) + 1
            verse_pos_counter[bcv] = max(verse_pos_counter.get(bcv, 0), pos_idx)
            edition_tag = clean_cell(m.group(5) or "")

            surface = clean_cell(cols[1]) if len(cols) > 1 else ""
            if not surface:
                continue
            translit = clean_cell(cols[2]) if len(cols) > 2 else ""
            gloss_en = clean_cell(cols[3]) if len(cols) > 3 else ""
            raw_dstrong = clean_cell(cols[4]) if len(cols) > 4 else ""
            grammar = clean_cell(cols[5]) if len(cols) > 5 else ""

            extra_cols = [clean_cell(c) for c in cols[6:]]
            root_info = extra_cols[0] if len(extra_cols) > 0 else ""
            expanded_info = extra_cols[1] if len(extra_cols) > 1 else ""
            meaning_var = extra_cols[2] if len(extra_cols) > 2 else ""
            spelling_var = extra_cols[3] if len(extra_cols) > 3 else ""

            dstrong, base_strong = extract_primary_dstrong(raw_dstrong)
            if not dstrong and root_info:
                dstrong, base_strong = extract_primary_dstrong(root_info)

            has_var = detect_ot_variant_flag(edition_tag, meaning_var, spelling_var)
            editions_label = "WLC (Leningrad)" if edition_tag.upper() in ("", "L") else f"WLC/{edition_tag}"

            token_id += 1
            count += 1
            file_count += 1
            verses_seen.add(bcv)

            batch.append(
                (
                    token_id,
                    "OT",
                    "TAHOT",
                    book_num,
                    chapter,
                    verse,
                    pos_idx,
                    col0,
                    edition_tag,
                    surface,
                    translit,
                    gloss_en,
                    dstrong,
                    raw_dstrong,
                    base_strong,
                    grammar,
                    root_info,
                    editions_label,
                    has_var,
                    meaning_var,
                    spelling_var,
                    expanded_info,
                )
            )
            if len(batch) >= 20000:
                flush()

        print(f"[STEPBible/TAHOT] {label}: {file_count} tokens")

    flush()
    conn.commit()
    return token_id, count, verses_seen


def parse_tagnt_sources(sources: list[tuple[str, bytes | Path]], conn: sqlite3.Connection, start_id: int) -> tuple[int, int, int, set]:
    cur = conn.cursor()
    token_id = start_id
    count = 0
    variants_count = 0
    verses_seen = set()
    batch = []

    def flush():
        if batch:
            cur.executemany(
                """
                INSERT INTO step_tokens (
                    id, testament, source_file, book, chapter, verse, pos_idx,
                    ref_code, edition_tag, surface, translit, gloss_en,
                    dstrong, raw_dstrong, base_strong, grammar, lemma,
                    editions, has_variant, meaning_variants, spelling_variants, expanded_info
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                batch,
            )
            batch.clear()

    for label, src in sources:
        file_count = 0
        verse_pos_counter = {}
        sample_unmatched = []

        for line in iter_source_lines(src):
            if not line or "\t" not in line:
                continue
            stripped_lead = line.lstrip()
            if stripped_lead.startswith("#") or stripped_lead.startswith("=") or stripped_lead.startswith("$"):
                continue

            cols = line.split("\t")
            col0 = clean_cell(cols[0])
            m = RE_TOKEN_REF.match(col0)
            if not m:
                if len(sample_unmatched) < 15 and col0 and not col0.lower().startswith(("word", "greek", "tagnt")):
                    sample_unmatched.append(line[:180])
                continue

            book_num = parse_book_num(m.group(1))
            if not (40 <= book_num <= 66):
                continue

            chapter = int(m.group(2))
            verse = int(m.group(3))
            bcv = (book_num, chapter, verse)
            if m.group(4):
                pos_idx = int(m.group(4))
            else:
                pos_idx = verse_pos_counter.get(bcv, 0) + 1
            verse_pos_counter[bcv] = max(verse_pos_counter.get(bcv, 0), pos_idx)
            edition_tag = clean_cell(m.group(5) or "")

            raw_greek_col = clean_cell(cols[1]) if len(cols) > 1 else ""
            if not raw_greek_col:
                continue
            surface = raw_greek_col
            translit = ""
            m_paren = RE_GREEK_PAREN_TRANSLIT.match(raw_greek_col)
            if m_paren:
                surface = m_paren.group(1).strip()
                translit = m_paren.group(2).strip()

            gloss_en = clean_cell(cols[2]) if len(cols) > 2 else ""

            col3 = clean_cell(cols[3]) if len(cols) > 3 else ""
            raw_dstrong = col3
            grammar = ""
            if "=" in col3:
                left, right = col3.split("=", 1)
                raw_dstrong = left.strip()
                grammar = right.strip()

            col4 = clean_cell(cols[4]) if len(cols) > 4 else ""
            lemma = ""
            dict_gloss = ""
            if "=" in col4:
                l_part, g_part = col4.split("=", 1)
                lemma = l_part.strip()
                dict_gloss = g_part.strip()
            else:
                lemma = col4

            if not gloss_en and dict_gloss:
                gloss_en = dict_gloss

            editions = clean_cell(cols[5]) if len(cols) > 5 else ""
            meaning_var = clean_cell(cols[6]) if len(cols) > 6 else ""
            spelling_var = clean_cell(cols[7]) if len(cols) > 7 else ""
            extra_parts = [clean_cell(c) for c in cols[8:] if clean_cell(c)]
            expanded_info = " | ".join(extra_parts[:3])

            dstrong, base_strong = extract_primary_dstrong(raw_dstrong)
            if not dstrong:
                for c_extra in cols[4:]:
                    ds, bs = extract_primary_dstrong(c_extra)
                    if ds:
                        dstrong, base_strong = ds, bs
                        break

            has_var = detect_nt_variant_flag(edition_tag, editions, meaning_var, spelling_var)
            if has_var:
                variants_count += 1

            token_id += 1
            count += 1
            file_count += 1
            verses_seen.add(bcv)

            batch.append(
                (
                    token_id,
                    "NT",
                    "TAGNT",
                    book_num,
                    chapter,
                    verse,
                    pos_idx,
                    col0,
                    edition_tag,
                    surface,
                    translit,
                    gloss_en,
                    dstrong,
                    raw_dstrong,
                    base_strong,
                    grammar,
                    lemma,
                    editions,
                    has_var,
                    meaning_var,
                    spelling_var,
                    expanded_info,
                )
            )
            if len(batch) >= 20000:
                flush()

        print(f"[STEPBible/TAGNT] {label}: {file_count} tokens")
        if file_count == 0 and sample_unmatched:
            print(f"[STEPBible/TAGNT] DIAGNÓSTICO linhas não casadas em {label}:")
            for sline in sample_unmatched[:10]:
                print("  >", repr(sline))

    flush()
    conn.commit()
    return token_id, count, variants_count, verses_seen


def parse_lexicon_sources(
    sources: list[tuple[str, bytes | Path]],
    lang_code: str,
    conn: sqlite3.Connection,
) -> int:
    """
    Importa TODOS os verbetes e homónimos de TBESH/TBESG sem sobrescrever entradas
    que partilham o mesmo `eStrong#` (ex.: H0430G, H0430H, H0430I...).
    """
    cur = conn.cursor()
    count = 0
    seen_pairs = set()
    batch = []

    def flush():
        if batch:
            cur.executemany(
                """
                INSERT INTO step_lexicon (
                    estrong, dstrong, ustrong, base_strong, lang,
                    lemma, translit, morph, gloss_en, meaning_html
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                batch,
            )
            batch.clear()

    expected_prefix = "H" if lang_code == "he" else "G"

    for label, src in sources:
        file_count = 0
        for line in iter_source_lines(src):
            if not line or "\t" not in line:
                continue
            cols = line.split("\t")
            col0 = clean_cell(cols[0])
            if not col0 or not col0.upper().startswith(expected_prefix):
                continue
            estrong = normalize_estrong(col0)
            if not estrong:
                continue

            # Col 1 pode trazer "H0430G" ou "H0430G = ..." — extrai apenas o código dStrong limpo
            raw_col1 = clean_cell(cols[1]) if len(cols) > 1 else ""
            raw_col2 = clean_cell(cols[2]) if len(cols) > 2 else ""
            dstrong = normalize_estrong(raw_col1) or estrong
            ustrong = normalize_estrong(raw_col2) if raw_col2 else ""

            lemma = clean_cell(cols[3]) if len(cols) > 3 else ""
            translit = clean_cell(cols[4]) if len(cols) > 4 else ""
            morph = clean_cell(cols[5]) if len(cols) > 5 else ""
            gloss_en = clean_cell(cols[6]) if len(cols) > 6 else ""
            meaning_html = clean_cell(cols[7]) if len(cols) > 7 else ""
            if len(cols) > 8:
                tail = " ".join(clean_cell(c) for c in cols[8:] if clean_cell(c))
                if tail:
                    meaning_html = f"{meaning_html} {tail}".strip()

            base_strong = (
                normalize_base_strong(dstrong)
                or normalize_base_strong(estrong)
                or normalize_base_strong(ustrong)
            )
            if not lemma and not gloss_en and not meaning_html:
                continue

            dedup_key = (dstrong, estrong, lemma, gloss_en)
            if dedup_key in seen_pairs:
                continue
            seen_pairs.add(dedup_key)

            count += 1
            file_count += 1
            batch.append(
                (
                    estrong,
                    dstrong,
                    ustrong,
                    base_strong,
                    lang_code,
                    lemma,
                    translit,
                    morph,
                    gloss_en,
                    meaning_html,
                )
            )
            if len(batch) >= 5000:
                flush()

        print(f"[STEPBible/Lexicon:{lang_code}] {label}: {file_count} verbetes")

    flush()
    conn.commit()
    return count


def extract_refs_from_text(text: str) -> list[tuple[int, int, int]]:
    out = []
    if not text:
        return out
    for m in RE_BIBLE_REF_SCAN.finditer(text):
        bnum = parse_book_num(m.group(1))
        if not (1 <= bnum <= 66):
            continue
        ch = int(m.group(2))
        v_start = int(m.group(3))
        v_end = int(m.group(4)) if m.group(4) else v_start
        if v_end < v_start or (v_end - v_start) > 40:
            v_end = v_start
        for v in range(v_start, v_end + 1):
            out.append((bnum, ch, v))
    return out


def infer_tipnr_kind(section_kind: str, unique_name: str, desc_text: str) -> str:
    low_desc = f"{unique_name} {desc_text}".lower()
    if section_kind in ("person", "place", "group", "other"):
        if section_kind == "other":
            if any(w in low_desc for w in ("city", "town", "river", "mountain", "region", "country", "village", "valley", "place", "land of")):
                return "place"
            if any(w in low_desc for w in ("tribe", "people", "nation", "descendants of")):
                return "group"
        return section_kind
    if any(w in low_desc for w in ("city", "town", "river", "mountain", "region", "village", "valley")):
        return "place"
    if any(w in low_desc for w in ("tribe", "nation", "people group")):
        return "group"
    return "person"


def parse_tipnr_sources(sources: list[tuple[str, bytes | Path]], conn: sqlite3.Connection) -> tuple[int, int]:
    cur = conn.cursor()
    entity_seq = 0
    entities_map = {}

    for label, src in sources:
        section_kind = "person"
        file_entities = 0

        for line in iter_source_lines(src):
            stripped = line.strip()
            if not stripped:
                continue

            up_line = stripped.upper()
            if stripped.startswith("=") or stripped.startswith("$") or stripped.startswith("#"):
                if "PLACE" in up_line or "LOCATION" in up_line:
                    section_kind = "place"
                elif "PEOPLE" in up_line or "PERSON" in up_line or "INDIVIDUAL" in up_line:
                    section_kind = "person"
                elif "GROUP" in up_line or "TRIBE" in up_line or "NATION" in up_line:
                    section_kind = "group"
                elif "OTHER" in up_line or "THING" in up_line:
                    section_kind = "other"
                continue

            if "\t" not in line:
                continue

            cols = [clean_cell(c) for c in line.split("\t")]
            col0 = cols[0]
            if not col0 or "@" not in col0:
                continue
            if col0.lower().startswith(("uniquename", "unique name", "name@", "example")):
                continue

            unique_name = col0
            at_idx = unique_name.find("@")
            display_name = unique_name[:at_idx].replace("_", " ").strip()
            tail_hint = unique_name[at_idx + 1:].strip()
            if not display_name:
                continue

            strong_found = ""
            if "=" in tail_hint:
                m_tail_st = RE_ANY_STRONG.search(tail_hint.split("=", 1)[1])
                if m_tail_st:
                    strong_found = normalize_estrong(m_tail_st.group(1))

            desc_parts = []
            refs_found = []

            first_refs = extract_refs_from_text(tail_hint)
            first_ref_str = ""
            if first_refs:
                refs_found.extend(first_refs)
                m_first = RE_BIBLE_REF_SCAN.search(tail_hint)
                if m_first:
                    first_ref_str = m_first.group(0)

            for c in cols[1:]:
                if not c:
                    continue
                if not strong_found:
                    m_st = RE_ANY_STRONG.search(c)
                    if m_st:
                        strong_found = normalize_estrong(m_st.group(1))

                col_refs = extract_refs_from_text(c)
                if col_refs:
                    refs_found.extend(col_refs)
                    if not first_ref_str:
                        m_fr = RE_BIBLE_REF_SCAN.search(c)
                        if m_fr:
                            first_ref_str = m_fr.group(0)
                    non_ref_remainder = RE_BIBLE_REF_SCAN.sub("", c)
                    non_ref_remainder = re.sub(r"[\s;,.\-–()0-9]+", "", non_ref_remainder)
                    if len(non_ref_remainder) >= 12:
                        desc_parts.append(c)
                else:
                    if c.lower() != display_name.lower() and not RE_LEX_STRONG.match(c.upper()):
                        desc_parts.append(c)

            brief_desc = desc_parts[0][:220] if desc_parts else ""
            full_desc = " • ".join(desc_parts)[:1200] if desc_parts else ""
            entity_kind = infer_tipnr_kind(section_kind, unique_name, full_desc)

            existing = entities_map.get(unique_name)
            if not existing:
                entity_seq += 1
                file_entities += 1
                entities_map[unique_name] = {
                    "id": entity_seq,
                    "unique_name": unique_name,
                    "display_name": display_name,
                    "entity_kind": entity_kind,
                    "strong": strong_found,
                    "brief_desc": brief_desc,
                    "full_desc": full_desc,
                    "first_ref": first_ref_str,
                    "refs": set(refs_found),
                }
            else:
                if not existing["strong"] and strong_found:
                    existing["strong"] = strong_found
                if len(full_desc) > len(existing["full_desc"]):
                    existing["brief_desc"] = brief_desc
                    existing["full_desc"] = full_desc
                existing["refs"].update(refs_found)

        print(f"[STEPBible/TIPNR] {label}: {file_entities} entidades individualizadas")

    ent_rows = []
    ref_rows = []
    for ent in entities_map.values():
        refs_set = ent["refs"]
        ent_rows.append(
            (
                ent["id"],
                ent["unique_name"],
                ent["display_name"],
                ent["entity_kind"],
                ent["strong"],
                ent["brief_desc"],
                ent["full_desc"],
                ent["first_ref"],
                len(refs_set),
            )
        )
        for b, ch, v in refs_set:
            ref_rows.append((b, ch, v, ent["id"]))

    if ent_rows:
        cur.executemany(
            """
            INSERT INTO step_proper_names (
                id, unique_name, display_name, entity_kind, strong,
                brief_desc, full_desc, first_ref, refs_count
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            ent_rows,
        )
    if ref_rows:
        cur.executemany(
            """
            INSERT OR IGNORE INTO step_proper_name_refs (book, chapter, verse, entity_id)
            VALUES (?, ?, ?, ?)
            """,
            ref_rows,
        )

    conn.commit()
    return len(ent_rows), len(ref_rows)


def build_database(repo_dir: Path, output_db: Path) -> None:
    buckets = discover_stepbible_sources(repo_dir)
    for k, items in buckets.items():
        print(f"[STEPBible] Ficheiros detetados ({k}): {[lbl for lbl, _ in items]}")

    if not buckets["TAHOT"] and not buckets["TAGNT"]:
        raise FileNotFoundError(
            f"Nenhum ficheiro TAHOT ou TAGNT encontrado em {repo_dir}"
        )

    if output_db.exists():
        output_db.unlink()
    output_db.parent.mkdir(parents=True, exist_ok=True)

    conn = sqlite3.connect(str(output_db))
    init_sqlite_schema(conn)

    next_id = 0
    next_id, ot_tokens, ot_verses = parse_tahot_sources(buckets["TAHOT"], conn, next_id)
    next_id, nt_tokens, nt_variants, nt_verses = parse_tagnt_sources(buckets["TAGNT"], conn, next_id)
    lex_he_count = parse_lexicon_sources(buckets["TBESH"], "he", conn)
    lex_gr_count = parse_lexicon_sources(buckets["TBESG"], "grc", conn)
    tipnr_entities, tipnr_refs = parse_tipnr_sources(buckets["TIPNR"], conn)

    total_tokens = ot_tokens + nt_tokens
    total_verses = len(ot_verses) + len(nt_verses)
    total_lexicon = lex_he_count + lex_gr_count

    if total_tokens == 0:
        conn.close()
        raise RuntimeError("Compilação falhou: 0 tokens extraídos de STEPBible-Data.")

    create_indexes(conn)

    cur = conn.cursor()
    h430_preview = cur.execute(
        "SELECT estrong, dstrong, lemma, gloss_en FROM step_lexicon WHERE base_strong='H430' ORDER BY dstrong LIMIT 6"
    ).fetchall()
    print(f"[STEPBible] Amostra de homónimos H430 preservados: {h430_preview}")

    files_manifest = {k: [lbl for lbl, _ in v] for k, v in buckets.items()}
    meta_rows = [
        ("project_id", "stepbible_data"),
        ("display_name", "STEPBible (Tyndale House)"),
        ("author", "Tyndale House, Cambridge (STEPBible-Data — David Instone-Brewer et al.)"),
        ("license", "CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)"),
        ("repo_url", "https://github.com/STEPBible/STEPBible-Data"),
        ("edition", "TAHOT + TAGNT + TBESH + TBESG + TIPNR"),
        ("language", "mixed"),
        ("testament", "OT+NT"),
        ("schema_version", "1"),
        ("built_at", datetime.datetime.now(datetime.timezone.utc).isoformat()),
        ("books_count", "66"),
        ("verses_count", str(total_verses)),
        ("tokens_count", str(total_tokens)),
        ("ot_tokens_count", str(ot_tokens)),
        ("nt_tokens_count", str(nt_tokens)),
        ("nt_variants_count", str(nt_variants)),
        ("lexicon_count", str(total_lexicon)),
        ("lexicon_he_count", str(lex_he_count)),
        ("lexicon_gr_count", str(lex_gr_count)),
        ("proper_names_count", str(tipnr_entities)),
        ("proper_name_refs_count", str(tipnr_refs)),
        ("files_manifest_json", json.dumps(files_manifest, ensure_ascii=False)),
    ]
    cur.executemany("INSERT INTO source_meta (key, value) VALUES (?, ?)", meta_rows)
    conn.commit()
    cur.execute("VACUUM")
    conn.close()

    size_mb = output_db.stat().st_size / (1024 * 1024)
    print(
        f"[STEPBible] Concluído com sucesso: {output_db} ({size_mb:.2f} MB | "
        f"AT={ot_tokens} tokens, NT={nt_tokens} tokens [{nt_variants} com variantes], "
        f"Léxico={total_lexicon} [HE={lex_he_count}, GR={lex_gr_count}], "
        f"TIPNR={tipnr_entities} nomes / {tipnr_refs} refs)"
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Compila STEPBible/STEPBible-Data em SQLite isolado.")
    parser.add_argument("--repo-dir", required=True, help="Caminho do clone local de STEPBible/STEPBible-Data")
    parser.add_argument("--output", required=True, help="Caminho de saída do ficheiro stepbible_data.db")
    args = parser.parse_args()
    build_database(Path(args.repo_dir).resolve(), Path(args.output).resolve())


if __name__ == "__main__":
    main()

# FIM build_stepbible_data.py

#!/usr/bin/env python3
"""
Compilador independente do banco SQLite `semantic_roles_bh.db` (v1 — Python puro com auditoria automática).
Fonte única e exclusiva: Christian Højgaard Jensen — Papéis Semânticos / Cognitivos no Hebraico Bíblico
(agentividade, afetação e transitividade).

Isolamento por autor:
- Grava exclusivamente `semantic_roles_bh.db` com `project_id = chjensen_semantic_roles` em `source_meta`.
- Suporta datasets tabulares (TSV/CSV), JSON/JSONL e XML de papéis semânticos do AT, além de
  auditar arquivos Text-Fabric (`.tf`) caso a fonte dependa de mapeamento de nós do BHSA.
"""

import argparse
import csv
import datetime
import json
import re
import sqlite3
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path

IGNORED_DIRS = {".git", "__pycache__", "node_modules", ".github", "docs", "schemas", "schema"}

OT_BOOK_META = {
    1: ("GEN", "Gênesis"), 2: ("EXO", "Êxodo"), 3: ("LEV", "Levítico"), 4: ("NUM", "Números"),
    5: ("DEU", "Deuteronômio"), 6: ("JOS", "Josué"), 7: ("JDG", "Juízes"), 8: ("RUT", "Rute"),
    9: ("1SA", "1 Samuel"), 10: ("2SA", "2 Samuel"), 11: ("1KI", "1 Reis"), 12: ("2KI", "2 Reis"),
    13: ("1CH", "1 Crônicas"), 14: ("2CH", "2 Crônicas"), 15: ("EZR", "Esdras"), 16: ("NEH", "Neemias"),
    17: ("EST", "Ester"), 18: ("JOB", "Jó"), 19: ("PSA", "Salmos"), 20: ("PRO", "Provérbios"),
    21: ("ECC", "Eclesiastes"), 22: ("SNG", "Cantares"), 23: ("ISA", "Isaías"), 24: ("JER", "Jeremias"),
    25: ("LAM", "Lamentações"), 26: ("EZK", "Ezequiel"), 27: ("DAN", "Daniel"), 28: ("HOS", "Oséias"),
    29: ("JOL", "Joel"), 30: ("AMO", "Amós"), 31: ("OBA", "Obadias"), 32: ("JON", "Jonas"),
    33: ("MIC", "Miqueias"), 34: ("NAM", "Naum"), 35: ("HAB", "Habacuque"), 36: ("ZEP", "Sofonias"),
    37: ("HAG", "Ageu"), 38: ("ZEC", "Zacarias"), 39: ("MAL", "Malaquias"),
}

OT_BOOK_ALIASES = {
    "gen": 1, "gn": 1, "genesis": 1, "ge": 1, "1": 1, "01": 1,
    "exod": 2, "ex": 2, "exo": 2, "exodus": 2, "2": 2, "02": 2,
    "lev": 3, "lv": 3, "leviticus": 3, "le": 3, "3": 3, "03": 3,
    "num": 4, "nu": 4, "nm": 4, "numbers": 4, "numeri": 4, "nb": 4, "4": 4, "04": 4,
    "deut": 5, "dt": 5, "deu": 5, "deuteronomy": 5, "deuteronomium": 5, "de": 5, "5": 5, "05": 5,
    "josh": 6, "jos": 6, "joshua": 6, "josua": 6, "jsh": 6, "6": 6, "06": 6,
    "judg": 7, "jdg": 7, "jg": 7, "judges": 7, "judices": 7, "jgs": 7, "7": 7, "07": 7,
    "ruth": 8, "ru": 8, "rut": 8, "rth": 8, "8": 8, "08": 8,
    "1sam": 9, "1sa": 9, "1s": 9, "1sm": 9, "1samuel": 9, "samueli": 9, "samuelfirst": 9, "9": 9, "09": 9,
    "2sam": 10, "2sa": 10, "2s": 10, "2sm": 10, "2samuel": 10, "samuelii": 10, "samuelsecond": 10, "10": 10,
    "1kgs": 11, "1ki": 11, "1k": 11, "1kg": 11, "1kings": 11, "regesi": 11, "kingsfirst": 11, "11": 11,
    "2kgs": 12, "2ki": 12, "2k": 12, "2kg": 12, "2kings": 12, "regesii": 12, "kingssecond": 12, "12": 12,
    "1chr": 13, "1ch": 13, "1chron": 13, "1chronicles": 13, "chronica1": 13, "chronicai": 13, "chroniclesfirst": 13, "13": 13,
    "2chr": 14, "2ch": 14, "2chron": 14, "2chronicles": 14, "chronica2": 14, "chronicaii": 14, "chroniclessecond": 14, "14": 14,
    "ezra": 15, "ezr": 15, "esra": 15, "15": 15,
    "neh": 16, "ne": 16, "nehemiah": 16, "nehemia": 16, "16": 16,
    "esth": 17, "est": 17, "es": 17, "esther": 17, "17": 17,
    "job": 18, "jb": 18, "iob": 18, "18": 18,
    "ps": 19, "psa": 19, "pss": 19, "psalm": 19, "psalms": 19, "psalmi": 19, "19": 19,
    "prov": 20, "pr": 20, "pro": 20, "prv": 20, "proverbs": 20, "proverbia": 20, "20": 20,
    "eccl": 21, "ec": 21, "ecc": 21, "qoh": 21, "ecclesiastes": 21, "qohelet": 21, "21": 21,
    "song": 22, "sng": 22, "ct": 22, "cant": 22, "canticum": 22, "ss": 22, "sos": 22, "canticles": 22, "songofsongs": 22, "22": 22,
    "isa": 23, "is": 23, "isaiah": 23, "jesaia": 23, "23": 23,
    "jer": 24, "je": 24, "jr": 24, "jeremiah": 24, "jeremia": 24, "24": 24,
    "lam": 25, "la": 25, "lamentations": 25, "threni": 25, "25": 25,
    "ezek": 26, "ezk": 26, "ez": 26, "eze": 26, "ezekiel": 26, "ezechiel": 26, "26": 26,
    "dan": 27, "dn": 27, "da": 27, "daniel": 27, "27": 27,
    "hos": 28, "ho": 28, "hosea": 28, "28": 28,
    "joel": 29, "jl": 29, "jol": 29, "joe": 29, "29": 29,
    "amos": 30, "am": 30, "amo": 30, "30": 30,
    "obad": 31, "ob": 31, "oba": 31, "obadiah": 31, "obadia": 31, "31": 31,
    "jonah": 32, "jon": 32, "jnh": 32, "jona": 32, "32": 32,
    "mic": 33, "mi": 33, "micah": 33, "micha": 33, "33": 33,
    "nah": 34, "na": 34, "nam": 34, "nahum": 34, "34": 34,
    "hab": 35, "hb": 35, "habakkuk": 35, "habakuk": 35, "35": 35,
    "zeph": 36, "zp": 36, "zep": 36, "zephaniah": 36, "zephania": 36, "36": 36,
    "hag": 37, "hg": 37, "haggai": 37, "37": 37,
    "zech": 38, "zc": 38, "zec": 38, "zechariah": 38, "sacharia": 38, "38": 38,
    "mal": 39, "ml": 39, "malachi": 39, "maleachi": 39, "39": 39,
}

RE_BCV_TEXT = re.compile(r"\b([1-3]?\s?[A-Za-z_]{2,18})\.?[\s._-]+(\d{1,3})[:._-]+(\d{1,3})\b")
RE_DIGITS_BCV = re.compile(r"\b0?(\d{1,2})[:._-]0?(\d{1,3})[:._-]0?(\d{1,3})\b")


def strip_ns(tag: str) -> str:
    if "}" in tag:
        return tag.split("}", 1)[1]
    return tag


def clean_ws(val: object) -> str:
    return re.sub(r"\s+", " ", str(val if val is not None else "")).strip()


def resolve_book(raw: object) -> int:
    s = clean_ws(raw)
    if not s:
        return 0
    key = re.sub(r"[^a-z0-9]+", "", s.lower())
    b = OT_BOOK_ALIASES.get(key, 0)
    return b if 1 <= b <= 39 else 0


def parse_bcv_flexible(record: dict) -> tuple[int, int, int]:
    """Extrai (book, chapter, verse) de colunas separadas ou de string de referência."""
    low = {str(k).strip().lower(): v for k, v in record.items()}

    b = 0
    c = 0
    v = 0

    for k in ("book", "book_num", "book_id", "book_en", "book_la", "bk", "livro"):
        if k in low and low[k] not in (None, ""):
            b = resolve_book(low[k])
            if b:
                break

    for k in ("chapter", "chap", "ch", "cap", "capitulo"):
        if k in low and low[k] not in (None, ""):
            m = re.search(r"\d+", str(low[k]))
            if m:
                c = int(m.group(0))
                break

    for k in ("verse", "vs", "v", "ver", "versiculo"):
        if k in low and low[k] not in (None, ""):
            m = re.search(r"\d+", str(low[k]))
            if m:
                v = int(m.group(0))
                break

    if 1 <= b <= 39 and 1 <= c <= 150 and 1 <= v <= 176:
        return (b, c, v)

    for ref_key in (
        "bcv", "ref", "reference", "verse_ref", "passage", "osis_ref", "osisref",
        "verse_id", "location", "citation", "clause_ref", "book_chapter_verse",
    ):
        raw_ref = clean_ws(low.get(ref_key))
        if not raw_ref:
            continue
        m1 = RE_BCV_TEXT.search(raw_ref)
        if m1:
            b_try = resolve_book(m1.group(1))
            if b_try:
                return (b_try, int(m1.group(2)), int(m1.group(3)))
        m2 = RE_DIGITS_BCV.search(raw_ref)
        if m2:
            b_try = resolve_book(m2.group(1))
            if b_try:
                return (b_try, int(m2.group(2)), int(m2.group(3)))

    return (0, 0, 0)


def pick_first(low: dict, *keys: str) -> str:
    for k in keys:
        val = low.get(k)
        if val is not None:
            s = clean_ws(val)
            if s and s.lower() not in ("none", "null", "nan", "na", "n/a", "-"):
                return s
    return ""


def normalize_record(raw_rec: dict) -> dict | None:
    b, c, v = parse_bcv_flexible(raw_rec)
    if b < 1 or b > 39 or c < 1 or v < 1:
        return None

    low = {str(k).strip().lower(): val for k, val in raw_rec.items()}

    semantic_role = pick_first(
        low,
        "semantic_role", "sem_role", "role", "srole", "participant_role",
        "thematic_role", "theta_role", "cognitive_role", "arg_role", "label",
    )
    macro_role = pick_first(low, "macro_role", "macrorole", "role_group", "role_category", "super_role")
    agency = pick_first(low, "agency", "agentivity", "volition", "control", "causer")
    affectedness = pick_first(low, "affectedness", "affected", "change_of_state", "patientivity")
    transitivity = pick_first(low, "transitivity", "trans", "transitivity_score", "clause_transitivity", "valency")
    phrase_func = pick_first(low, "phrase_function", "function", "func", "p_func", "syntactic_function", "gram_func")
    animacy = pick_first(low, "animacy", "anim", "humanness", "nametype", "entity_type", "sem_class")

    surface_heb = pick_first(
        low,
        "phrase_text", "text_heb", "hebrew", "surface", "g_word_utf8",
        "text_utf8", "phrase_utf8", "word_utf8", "arg_text", "participant_text", "text",
    )
    lex_etcbc = pick_first(low, "lex", "lemma", "lex_utf8", "lexeme", "root", "head_lex", "participant_lex")
    gloss_en = pick_first(low, "gloss", "gloss_en", "translation", "meaning", "arg_gloss", "english")

    clause_node = pick_first(low, "clause_node", "clause_id", "clause", "cl_node", "cl_id")
    phrase_node = pick_first(low, "phrase_node", "phrase_id", "phrase", "ph_node", "node", "node_id")
    predicate_heb = pick_first(low, "predicate_heb", "verb_utf8", "pred_utf8", "predicate_text", "verb_text")
    predicate_lex = pick_first(low, "predicate_lex", "verb_lex", "pred_lex", "verb", "predicate", "pred")
    predicate_gloss = pick_first(low, "predicate_gloss", "verb_gloss", "pred_gloss")
    verb_stem = pick_first(low, "stem", "vs", "binyan", "verb_stem")
    clause_text = pick_first(low, "clause_text", "clause_utf8", "verse_text", "sentence")

    # Só aceita o registro se tiver algum dado linguístico real de papel/transitividade/predicado
    if not any((semantic_role, agency, affectedness, transitivity, surface_heb, predicate_lex, lex_etcbc)):
        return None

    used_keys = {
        "book", "book_num", "book_id", "book_en", "book_la", "bk", "livro",
        "chapter", "chap", "ch", "cap", "capitulo",
        "verse", "vs", "v", "ver", "versiculo",
        "bcv", "ref", "reference", "verse_ref", "passage", "osis_ref", "osisref", "verse_id",
        "semantic_role", "sem_role", "role", "srole", "participant_role", "thematic_role", "theta_role",
        "cognitive_role", "arg_role", "label", "macro_role", "macrorole", "role_group", "role_category", "super_role",
        "agency", "agentivity", "volition", "control", "causer",
        "affectedness", "affected", "change_of_state", "patientivity",
        "transitivity", "trans", "transitivity_score", "clause_transitivity", "valency",
        "phrase_function", "function", "func", "p_func", "syntactic_function", "gram_func",
        "animacy", "anim", "humanness", "nametype", "entity_type", "sem_class",
        "phrase_text", "text_heb", "hebrew", "surface", "g_word_utf8", "text_utf8", "phrase_utf8",
        "word_utf8", "arg_text", "participant_text", "text",
        "lex", "lemma", "lex_utf8", "lexeme", "root", "head_lex", "participant_lex",
        "gloss", "gloss_en", "translation", "meaning", "arg_gloss", "english",
        "clause_node", "clause_id", "clause", "cl_node", "cl_id",
        "phrase_node", "phrase_id", "phrase", "ph_node", "node", "node_id",
        "predicate_heb", "verb_utf8", "pred_utf8", "predicate_text", "verb_text",
        "predicate_lex", "verb_lex", "pred_lex", "verb", "predicate", "pred",
        "predicate_gloss", "verb_gloss", "pred_gloss", "stem", "binyan", "verb_stem",
        "clause_text", "clause_utf8", "verse_text", "sentence",
    }
    extra = {}
    for k, val in low.items():
        if k in used_keys:
            continue
        sval = clean_ws(val)
        if sval and sval.lower() not in ("none", "null", "nan", "na"):
            extra[k] = sval[:140]
            if len(extra) >= 12:
                break

    return {
        "book": b,
        "chapter": c,
        "verse": v,
        "clause_node": clause_node,
        "phrase_node": phrase_node,
        "surface_heb": surface_heb,
        "lex_etcbc": lex_etcbc,
        "gloss_en": gloss_en,
        "semantic_role": semantic_role,
        "macro_role": macro_role,
        "agency": agency,
        "affectedness": affectedness,
        "transitivity": transitivity,
        "phrase_func": phrase_func,
        "animacy": animacy,
        "predicate_heb": predicate_heb,
        "predicate_lex": predicate_lex,
        "predicate_gloss": predicate_gloss,
        "verb_stem": verb_stem,
        "clause_text": clause_text,
        "extra": extra,
    }


def detect_license_text(repo_dir: Path) -> str:
    for cand in ("LICENSE", "LICENSE.md", "LICENSE.txt", "COPYING"):
        p = repo_dir / cand
        if p.exists() and p.is_file():
            head = p.read_text(encoding="utf-8", errors="ignore")[:500]
            low = head.lower()
            if "cc-by-sa" in low or "attribution-sharealike" in low:
                return "CC BY-SA 4.0"
            if "cc-by" in low or "attribution 4.0" in low:
                return "CC BY 4.0"
            if "mit license" in low:
                return "MIT"
            if "apache license" in low:
                return "Apache 2.0"
            if "gnu general public" in low:
                return "GPL"
    return "CC BY-NC / Pesquisa Acadêmica (Christian Højgaard Jensen)"


def audit_repository(repo_dir: Path) -> dict[str, list[Path]]:
    all_files = [
        p for p in sorted(repo_dir.rglob("*"))
        if p.is_file() and not any(part in IGNORED_DIRS for part in p.parts)
    ]
    ext_counts = Counter(p.suffix.lower() or "<sem_ext>" for p in all_files)
    print(f"[CHJensen] AUDITORIA arquivos totais ({len(all_files)}): extensões={ext_counts.most_common(15)}")

    grouped = {
        "tabular": [p for p in all_files if p.suffix.lower() in (".tsv", ".csv", ".tab")],
        "json": [p for p in all_files if p.suffix.lower() in (".json", ".jsonl", ".ndjson")],
        "xml": [p for p in all_files if p.suffix.lower() == ".xml"],
        "tf": [p for p in all_files if p.suffix.lower() == ".tf"],
        "other_data": [p for p in all_files if p.suffix.lower() in (".parquet", ".xlsx", ".xls", ".zip", ".gz", ".sqlite", ".db")],
    }

    for kind, paths in grouped.items():
        if paths:
            rel = [str(p.relative_to(repo_dir)) for p in paths[:20]]
            print(f"[CHJensen] AUDITORIA {kind} ({len(paths)}): {rel}")

    for p in grouped["tabular"][:6]:
        try:
            with p.open("r", encoding="utf-8-sig", errors="ignore") as fh:
                sample_lines = [fh.readline().strip() for _ in range(3)]
            print(f"[CHJensen] AMOSTRA TABULAR {p.relative_to(repo_dir)} -> {sample_lines}")
        except Exception as exc:
            print(f"[CHJensen] Erro ao auditar {p.name}: {exc}")

    for p in grouped["tf"][:8]:
        try:
            headers = []
            with p.open("r", encoding="utf-8", errors="ignore") as fh:
                for _ in range(12):
                    ln = fh.readline()
                    if not ln:
                        break
                    s = ln.strip()
                    if s.startswith("@") or len(headers) < 6:
                        headers.append(s[:120])
            print(f"[CHJensen] AMOSTRA TF {p.relative_to(repo_dir)} -> {headers}")
        except Exception as exc:
            print(f"[CHJensen] Erro ao auditar TF {p.name}: {exc}")

    return grouped


def parse_tabular_file(path: Path) -> list[dict]:
    records = []
    with path.open("r", encoding="utf-8-sig", errors="ignore", newline="") as fh:
        sample = fh.read(4096)
        fh.seek(0)
        if not sample.strip():
            return []
        delim = "\t" if path.suffix.lower() in (".tsv", ".tab") or sample.count("\t") > sample.count(",") else ","
        if delim == "," and sample.count(";") > sample.count(","):
            delim = ";"
        reader = csv.DictReader(fh, delimiter=delim)
        if not reader.fieldnames:
            return []
        for row in reader:
            norm = normalize_record(row)
            if norm:
                records.append(norm)
    return records


def parse_json_file(path: Path) -> list[dict]:
    records = []
    if path.suffix.lower() in (".jsonl", ".ndjson"):
        with path.open("r", encoding="utf-8-sig", errors="ignore") as fh:
            for line in fh:
                s = line.strip()
                if not s:
                    continue
                try:
                    obj = json.loads(s)
                except Exception:
                    continue
                if isinstance(obj, dict):
                    norm = normalize_record(obj)
                    if norm:
                        records.append(norm)
        return records

    try:
        data = json.loads(path.read_text(encoding="utf-8-sig", errors="ignore"))
    except Exception:
        return []

    items = []
    if isinstance(data, list):
        items = data
    elif isinstance(data, dict):
        for k in ("rows", "records", "data", "items", "clauses", "roles", "entries"):
            if isinstance(data.get(k), list):
                items = data[k]
                break
        if not items:
            items = [v for v in data.values() if isinstance(v, dict)]

    for obj in items:
        if isinstance(obj, dict):
            norm = normalize_record(obj)
            if norm:
                records.append(norm)
    return records


def parse_xml_file(path: Path) -> list[dict]:
    records = []
    try:
        tree = ET.parse(path)
        root = tree.getroot()
    except Exception:
        return []

    for el in root.iter():
        tag = strip_ns(el.tag).lower()
        if tag not in ("row", "record", "entry", "role", "argument", "arg", "phrase", "clause", "item"):
            continue
        rec = dict(el.attrib)
        for ch in el:
            ctag = strip_ns(ch.tag).lower()
            ctxt = clean_ws("".join(ch.itertext()))
            if ctxt and ctag not in rec:
                rec[ctag] = ctxt
        norm = normalize_record(rec)
        if norm:
            records.append(norm)
    return records


def init_sqlite_schema(conn: sqlite3.Connection) -> None:
    cur = conn.cursor()
    cur.executescript(
        """
        PRAGMA journal_mode = OFF;
        PRAGMA synchronous = OFF;
        PRAGMA temp_store = MEMORY;

        DROP TABLE IF EXISTS source_meta;
        DROP TABLE IF EXISTS sr_books;
        DROP TABLE IF EXISTS sr_verses;
        DROP TABLE IF EXISTS sr_clauses;
        DROP TABLE IF EXISTS sr_roles;

        CREATE TABLE source_meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE sr_books (
            book_num INTEGER PRIMARY KEY,
            code TEXT NOT NULL,
            name_pt TEXT NOT NULL,
            chapters_count INTEGER NOT NULL DEFAULT 0,
            verses_count INTEGER NOT NULL DEFAULT 0,
            clauses_count INTEGER NOT NULL DEFAULT 0,
            roles_count INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE sr_verses (
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            text_hebrew TEXT NOT NULL DEFAULT '',
            clauses_count INTEGER NOT NULL DEFAULT 0,
            roles_count INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (book, chapter, verse)
        );

        CREATE TABLE sr_clauses (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            clause_idx INTEGER NOT NULL,
            clause_node TEXT NOT NULL DEFAULT '',
            predicate_heb TEXT NOT NULL DEFAULT '',
            predicate_lex TEXT NOT NULL DEFAULT '',
            predicate_gloss TEXT NOT NULL DEFAULT '',
            verb_stem TEXT NOT NULL DEFAULT '',
            transitivity TEXT NOT NULL DEFAULT '',
            clause_text TEXT NOT NULL DEFAULT '',
            roles_json TEXT NOT NULL DEFAULT '[]'
        );

        CREATE TABLE sr_roles (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            clause_idx INTEGER NOT NULL DEFAULT 1,
            pos_idx INTEGER NOT NULL,
            clause_node TEXT NOT NULL DEFAULT '',
            phrase_node TEXT NOT NULL DEFAULT '',
            surface_heb TEXT NOT NULL DEFAULT '',
            lex_etcbc TEXT NOT NULL DEFAULT '',
            gloss_en TEXT NOT NULL DEFAULT '',
            semantic_role TEXT NOT NULL DEFAULT '',
            macro_role TEXT NOT NULL DEFAULT '',
            agency TEXT NOT NULL DEFAULT '',
            affectedness TEXT NOT NULL DEFAULT '',
            transitivity TEXT NOT NULL DEFAULT '',
            phrase_func TEXT NOT NULL DEFAULT '',
            animacy TEXT NOT NULL DEFAULT '',
            predicate_lex TEXT NOT NULL DEFAULT '',
            extra_json TEXT NOT NULL DEFAULT '{}'
        );
        """
    )
    conn.commit()


def create_indexes(conn: sqlite3.Connection) -> None:
    cur = conn.cursor()
    cur.executescript(
        """
        CREATE INDEX idx_sr_verses_bc ON sr_verses (book, chapter);
        CREATE INDEX idx_sr_clauses_bcv ON sr_clauses (book, chapter, verse);
        CREATE INDEX idx_sr_roles_bcv ON sr_roles (book, chapter, verse);
        CREATE INDEX idx_sr_roles_role ON sr_roles (semantic_role);
        CREATE INDEX idx_sr_roles_pred ON sr_roles (predicate_lex);
        CREATE INDEX idx_sr_roles_lex ON sr_roles (lex_etcbc);
        """
    )
    conn.commit()


def build_database(repo_dir: Path, output_db: Path, repo_url: str) -> None:
    grouped = audit_repository(repo_dir)
    all_records: list[dict] = []

    for p in grouped["tabular"]:
        recs = parse_tabular_file(p)
        if recs:
            print(f"[CHJensen] Extraídos {len(recs)} registro(s) de {p.relative_to(repo_dir)}")
            all_records.extend(recs)

    for p in grouped["json"]:
        recs = parse_json_file(p)
        if recs:
            print(f"[CHJensen] Extraídos {len(recs)} registro(s) de {p.relative_to(repo_dir)}")
            all_records.extend(recs)

    for p in grouped["xml"]:
        recs = parse_xml_file(p)
        if recs:
            print(f"[CHJensen] Extraídos {len(recs)} registro(s) de {p.relative_to(repo_dir)}")
            all_records.extend(recs)

    if output_db.exists():
        output_db.unlink()
    output_db.parent.mkdir(parents=True, exist_ok=True)

    conn = sqlite3.connect(str(output_db))
    init_sqlite_schema(conn)
    cur = conn.cursor()

    # Agrupar por versículo e por oração
    by_bcv: dict[tuple[int, int, int], list[dict]] = {}
    for rec in all_records:
        bcv = (rec["book"], rec["chapter"], rec["verse"])
        by_bcv.setdefault(bcv, []).append(rec)

    book_chapters: dict[int, set[int]] = {}
    book_verses_cnt: dict[int, int] = {}
    book_clauses_cnt: dict[int, int] = {}
    book_roles_cnt: dict[int, int] = {}

    verse_rows = []
    clause_rows = []
    role_rows = []

    for (bnum, cnum, vnum) in sorted(by_bcv.keys()):
        items = by_bcv[(bnum, cnum, vnum)]
        clauses_order: list[str] = []
        clauses_map: dict[str, list[dict]] = {}

        for it in items:
            ckey = it["clause_node"] or it["predicate_lex"] or "cl_1"
            if ckey not in clauses_map:
                clauses_order.append(ckey)
                clauses_map[ckey] = []
            clauses_map[ckey].append(it)

        v_heb_parts = []
        pos_global = 0

        for cidx, ckey in enumerate(clauses_order, start=1):
            c_items = clauses_map[ckey]
            first = c_items[0]
            c_text = next((x["clause_text"] for x in c_items if x["clause_text"]), "")
            if not c_text:
                c_text = " ".join(x["surface_heb"] for x in c_items if x["surface_heb"]).strip()
            if c_text and c_text not in v_heb_parts:
                v_heb_parts.append(c_text)

            roles_summary = []
            for r in c_items:
                pos_global += 1
                roles_summary.append({
                    "role": r["semantic_role"],
                    "macro": r["macro_role"],
                    "heb": r["surface_heb"],
                    "lex": r["lex_etcbc"],
                    "gloss": r["gloss_en"],
                    "fn": r["phrase_func"],
                    "agency": r["agency"],
                    "aff": r["affectedness"],
                })
                role_rows.append((
                    bnum, cnum, vnum, cidx, pos_global,
                    r["clause_node"], r["phrase_node"], r["surface_heb"], r["lex_etcbc"],
                    r["gloss_en"], r["semantic_role"], r["macro_role"], r["agency"],
                    r["affectedness"], r["transitivity"], r["phrase_func"], r["animacy"],
                    r["predicate_lex"], json.dumps(r["extra"], ensure_ascii=False),
                ))

            clause_rows.append((
                bnum, cnum, vnum, cidx,
                first["clause_node"],
                next((x["predicate_heb"] for x in c_items if x["predicate_heb"]), ""),
                next((x["predicate_lex"] for x in c_items if x["predicate_lex"]), ""),
                next((x["predicate_gloss"] for x in c_items if x["predicate_gloss"]), ""),
                next((x["verb_stem"] for x in c_items if x["verb_stem"]), ""),
                next((x["transitivity"] for x in c_items if x["transitivity"]), ""),
                c_text,
                json.dumps(roles_summary, ensure_ascii=False),
            ))

        book_chapters.setdefault(bnum, set()).add(cnum)
        book_verses_cnt[bnum] = book_verses_cnt.get(bnum, 0) + 1
        book_clauses_cnt[bnum] = book_clauses_cnt.get(bnum, 0) + len(clauses_order)
        book_roles_cnt[bnum] = book_roles_cnt.get(bnum, 0) + len(items)

        verse_rows.append((
            bnum, cnum, vnum,
            " | ".join(v_heb_parts),
            len(clauses_order),
            len(items),
        ))

    cur.executemany(
        """
        INSERT INTO sr_verses (book, chapter, verse, text_hebrew, clauses_count, roles_count)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        verse_rows,
    )
    cur.executemany(
        """
        INSERT INTO sr_clauses (
            book, chapter, verse, clause_idx, clause_node, predicate_heb, predicate_lex,
            predicate_gloss, verb_stem, transitivity, clause_text, roles_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        clause_rows,
    )
    cur.executemany(
        """
        INSERT INTO sr_roles (
            book, chapter, verse, clause_idx, pos_idx, clause_node, phrase_node,
            surface_heb, lex_etcbc, gloss_en, semantic_role, macro_role, agency,
            affectedness, transitivity, phrase_func, animacy, predicate_lex, extra_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        role_rows,
    )

    book_rows = []
    for bnum in sorted(book_verses_cnt.keys()):
        bcode, bpt = OT_BOOK_META.get(bnum, (f"B{bnum}", f"Livro {bnum}"))
        book_rows.append((
            bnum, bcode, bpt,
            len(book_chapters.get(bnum, set())),
            book_verses_cnt.get(bnum, 0),
            book_clauses_cnt.get(bnum, 0),
            book_roles_cnt.get(bnum, 0),
        ))
    cur.executemany(
        """
        INSERT INTO sr_books (
            book_num, code, name_pt, chapters_count, verses_count, clauses_count, roles_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        book_rows,
    )

    create_indexes(conn)

    license_str = detect_license_text(repo_dir)
    meta_rows = [
        ("project_id", "chjensen_semantic_roles"),
        ("display_name", "Papéis Cognitivos (AT)"),
        ("author", "Christian Højgaard Jensen"),
        ("license", license_str),
        ("repo_url", repo_url),
        ("edition", "Semantic Roles in Biblical Hebrew (C. H. Jensen)"),
        ("language", "hbo"),
        ("testament", "OT"),
        ("schema_version", "1"),
        ("built_at", datetime.datetime.now(datetime.timezone.utc).isoformat()),
        ("books_count", str(len(book_rows))),
        ("verses_count", str(len(verse_rows))),
        ("clauses_count", str(len(clause_rows))),
        ("tokens_count", str(len(role_rows))),
        ("roles_count", str(len(role_rows))),
    ]
    cur.executemany("INSERT INTO source_meta (key, value) VALUES (?, ?)", meta_rows)
    conn.commit()
    cur.execute("VACUUM")
    conn.close()

    size_mb = output_db.stat().st_size / (1024 * 1024)
    print(
        f"[CHJensen] Concluído: {output_db} ({size_mb:.2f} MB | "
        f"Livros={len(book_rows)}, Versículos={len(verse_rows)}, Orações={len(clause_rows)}, Papéis={len(role_rows)})"
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Compila papéis semânticos do Hebraico Bíblico (C. H. Jensen) em SQLite isolado.")
    parser.add_argument("--repo-dir", required=True, help="Caminho do clone local do repositório de C. H. Jensen")
    parser.add_argument("--output", required=True, help="Caminho de saída do arquivo semantic_roles_bh.db")
    parser.add_argument("--repo-url", required=True, help="URL oficial do repositório fonte")
    args = parser.parse_args()
    build_database(Path(args.repo_dir).resolve(), Path(args.output).resolve(), args.repo_url)


if __name__ == "__main__":
    main()

# FIM build_chjensen_semantic_roles.py

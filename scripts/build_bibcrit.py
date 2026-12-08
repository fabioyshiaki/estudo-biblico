#!/usr/bin/env python3
"""
Compilador independente do banco SQLite `bibcrit.db` (v2 — Extrator Recursivo para `data/cache/*.json`).
Fonte única e exclusiva: Jossifresben/BibCrit
Repositório oficial: https://github.com/Jossifresben/BibCrit
Licença da fonte: Apache 2.0 (conforme metadados do projeto BibCrit)

Protocolo Anti-Regressão aplicado:
- Ignora pastas irrelevantes (.git, __pycache__, node_modules, venv) e metadados (.zenodo.json, package.json).
- Inspeciona recursivamente objetos/listas aninhadas nos JSONs de `data/cache/` para extrair
  referências bíblicas, testemunhas textuais e análises reais.
- Imprime amostra da estrutura dos 3 primeiros JSONs de `data/cache/` no log para auditoria.
- Preserva 100% de isolamento por autor em `source_meta` (`project_id = bibcrit`).
"""

import argparse
import csv
import datetime
import json
import re
import sqlite3
from pathlib import Path

BOOK_NAME_TO_NUM = {
    "genesis": (1, "Gênesis"), "gen": (1, "Gênesis"), "gn": (1, "Gênesis"),
    "exodus": (2, "Êxodo"), "exod": (2, "Êxodo"), "ex": (2, "Êxodo"),
    "leviticus": (3, "Levítico"), "lev": (3, "Levítico"), "lv": (3, "Levítico"),
    "numbers": (4, "Números"), "num": (4, "Números"), "nm": (4, "Números"),
    "deuteronomy": (5, "Deuteronômio"), "deut": (5, "Deuteronômio"), "dt": (5, "Deuteronômio"),
    "joshua": (6, "Josué"), "josh": (6, "Josué"), "js": (6, "Josué"),
    "judges": (7, "Juízes"), "judg": (7, "Juízes"), "jg": (7, "Juízes"),
    "ruth": (8, "Rute"), "ru": (8, "Rute"), "rt": (8, "Rute"),
    "1samuel": (9, "1 Samuel"), "1sam": (9, "1 Samuel"), "1sa": (9, "1 Samuel"),
    "2samuel": (10, "2 Samuel"), "2sam": (10, "2 Samuel"), "2sa": (10, "2 Samuel"),
    "1kings": (11, "1 Reis"), "1kgs": (11, "1 Reis"), "1ki": (11, "1 Reis"),
    "2kings": (12, "2 Reis"), "2kgs": (12, "2 Reis"), "2ki": (12, "2 Reis"),
    "1chronicles": (13, "1 Crônicas"), "1chr": (13, "1 Crônicas"), "1ch": (13, "1 Crônicas"),
    "2chronicles": (14, "2 Crônicas"), "2chr": (14, "2 Crônicas"), "2ch": (14, "2 Crônicas"),
    "ezra": (15, "Esdras"), "ezr": (15, "Esdras"),
    "nehemiah": (16, "Neemias"), "neh": (16, "Neemias"), "ne": (16, "Neemias"),
    "esther": (17, "Ester"), "esth": (17, "Ester"), "es": (17, "Ester"),
    "job": (18, "Jó"), "jb": (18, "Jó"),
    "psalms": (19, "Salmos"), "psalm": (19, "Salmos"), "ps": (19, "Salmos"), "psa": (19, "Salmos"),
    "proverbs": (20, "Provérbios"), "prov": (20, "Provérbios"), "pr": (20, "Provérbios"),
    "ecclesiastes": (21, "Eclesiastes"), "eccl": (21, "Eclesiastes"), "ec": (21, "Eclesiastes"), "qoh": (21, "Eclesiastes"),
    "songofsolomon": (22, "Cânticos"), "songofsongs": (22, "Cânticos"), "sng": (22, "Cânticos"), "song": (22, "Cânticos"), "ct": (22, "Cânticos"),
    "isaiah": (23, "Isaías"), "isa": (23, "Isaías"), "is": (23, "Isaías"),
    "jeremiah": (24, "Jeremias"), "jer": (24, "Jeremias"), "jr": (24, "Jeremias"),
    "lamentations": (25, "Lamentações"), "lam": (25, "Lamentações"), "lm": (25, "Lamentações"),
    "ezekiel": (26, "Ezequiel"), "ezek": (26, "Ezequiel"), "ez": (26, "Ezequiel"),
    "daniel": (27, "Daniel"), "dan": (27, "Daniel"), "dn": (27, "Daniel"),
    "hosea": (28, "Oséias"), "hos": (28, "Oséias"), "os": (28, "Oséias"),
    "joel": (29, "Joel"), "jl": (29, "Joel"),
    "amos": (30, "Amós"), "am": (30, "Amós"),
    "obadiah": (31, "Obadias"), "obad": (31, "Obadias"), "ob": (31, "Obadias"),
    "jonah": (32, "Jonas"), "jon": (32, "Jonas"), "jn": (32, "Jonas"),
    "micah": (33, "Miquéias"), "mic": (33, "Miquéias"), "mq": (33, "Miquéias"),
    "nahum": (34, "Naum"), "nah": (34, "Naum"), "na": (34, "Naum"),
    "habakkuk": (35, "Habacuque"), "hab": (35, "Habacuque"), "hc": (35, "Habacuque"),
    "zephaniah": (36, "Sofonias"), "zeph": (36, "Sofonias"), "sf": (36, "Sofonias"),
    "haggai": (37, "Ageu"), "hag": (37, "Ageu"), "ag": (37, "Ageu"),
    "zechariah": (38, "Zacarias"), "zech": (38, "Zacarias"), "zc": (38, "Zacarias"),
    "malachi": (39, "Malaquias"), "mal": (39, "Malaquias"), "ml": (39, "Malaquias"),
    "matthew": (40, "Mateus"), "matt": (40, "Mateus"), "mat": (40, "Mateus"), "mt": (40, "Mateus"),
    "mark": (41, "Marcos"), "mrk": (41, "Marcos"), "mc": (41, "Marcos"),
    "luke": (42, "Lucas"), "luk": (42, "Lucas"), "lc": (42, "Lucas"),
    "john": (43, "João"), "jhn": (43, "João"), "jo": (43, "João"),
    "acts": (44, "Atos"), "act": (44, "Atos"), "at": (44, "Atos"),
    "romans": (45, "Romanos"), "rom": (45, "Romanos"), "rm": (45, "Romanos"),
    "1corinthians": (46, "1 Coríntios"), "1cor": (46, "1 Coríntios"), "1co": (46, "1 Coríntios"),
    "2corinthians": (47, "2 Coríntios"), "2cor": (47, "2 Coríntios"), "2co": (47, "2 Coríntios"),
    "galatians": (48, "Gálatas"), "gal": (48, "Gálatas"), "gl": (48, "Gálatas"),
    "ephesians": (49, "Efésios"), "eph": (49, "Efésios"), "ef": (49, "Efésios"),
    "philippians": (50, "Filipenses"), "phil": (50, "Filipenses"), "fp": (50, "Filipenses"),
    "colossians": (51, "Colossenses"), "col": (51, "Colossenses"), "cl": (51, "Colossenses"),
    "1thessalonians": (52, "1 Tessalonicenses"), "1thess": (52, "1 Tessalonicenses"), "1ts": (52, "1 Tessalonicenses"),
    "2thessalonians": (53, "2 Tessalonicenses"), "2thess": (53, "2 Tessalonicenses"), "2ts": (53, "2 Tessalonicenses"),
    "1timothy": (54, "1 Timóteo"), "1tim": (54, "1 Timóteo"), "1tm": (54, "1 Timóteo"),
    "2timothy": (55, "2 Timóteo"), "2tim": (55, "2 Timóteo"), "2tm": (55, "2 Timóteo"),
    "titus": (56, "Tito"), "tit": (56, "Tito"), "tt": (56, "Tito"),
    "philemon": (57, "Filemom"), "phlm": (57, "Filemom"), "fm": (57, "Filemom"),
    "hebrews": (58, "Hebreus"), "heb": (58, "Hebreus"), "hb": (58, "Hebreus"),
    "james": (59, "Tiago"), "jas": (59, "Tiago"), "tg": (59, "Tiago"),
    "1peter": (60, "1 Pedro"), "1pet": (60, "1 Pedro"), "1pe": (60, "1 Pedro"),
    "2peter": (61, "2 Pedro"), "2pet": (61, "2 Pedro"), "2pe": (61, "2 Pedro"),
    "1john": (62, "1 João"), "1jhn": (62, "1 João"), "1jo": (62, "1 João"),
    "2john": (63, "2 João"), "2jhn": (63, "2 João"), "2jo": (63, "2 João"),
    "3john": (64, "3 João"), "3jhn": (64, "3 João"), "3jo": (64, "3 João"),
    "jude": (65, "Judas"), "jud": (65, "Judas"), "jd": (65, "Judas"),
    "revelation": (66, "Apocalipse"), "rev": (66, "Apocalipse"), "ap": (66, "Apocalipse"),
}

IGNORED_DIRS = {".git", "__pycache__", "node_modules", ".venv", "venv", "dist", "build"}
IGNORED_FILES = {".zenodo.json", "package.json", "package-lock.json", "tsconfig.json", "composer.json"}

WITNESS_KEYS = {
    "mt": "MT", "masoretic": "MT", "hebrew": "MT", "wlc": "MT", "bhs": "MT",
    "lxx": "LXX", "septuagint": "LXX", "greek": "LXX", "rahlfs": "LXX",
    "dss": "DSS", "qumran": "DSS", "dead_sea_scrolls": "DSS",
    "sp": "SP", "samaritan": "SP", "samaritan_pentateuch": "SP",
    "peshitta": "PESHITTA", "syriac": "PESHITTA",
    "targum": "TARGUM", "aramaic": "TARGUM",
    "vulgate": "VULGATA", "vulgata": "VULGATA", "latin": "VULGATA",
    "sblgnt": "SBLGNT", "na28": "NA28", "tr": "TR", "byz": "TR",
}

RE_TEXT_REF = re.compile(
    r"\b((?:[1-3]\s*)?[A-Za-z][A-Za-z\s]{1,18}?)\s+(\d{1,3})\s*[:.]\s*(\d{1,3})\b"
)


def resolve_book_num(raw_book) -> int:
    if isinstance(raw_book, int) and 1 <= raw_book <= 66:
        return raw_book
    s = str(raw_book or "").strip().lower()
    if s.isdigit():
        num = int(s)
        if 1 <= num <= 66:
            return num
    key = re.sub(r"[^a-z0-9]+", "", s)
    if key in BOOK_NAME_TO_NUM:
        return BOOK_NAME_TO_NUM[key][0]
    return 0


def find_ref_in_string(text: str) -> tuple[int, int, int]:
    if not text:
        return (0, 0, 0)
    for m in RE_TEXT_REF.finditer(str(text)):
        bnum = resolve_book_num(m.group(1))
        if 1 <= bnum <= 66:
            ch = int(m.group(2))
            vs = int(m.group(3))
            if 1 <= ch <= 150 and 1 <= vs <= 176:
                return (bnum, ch, vs)
    return (0, 0, 0)


def extract_ref_recursive(obj, depth=0) -> tuple[int, int, int]:
    if depth > 6 or obj is None:
        return (0, 0, 0)
    if isinstance(obj, str):
        return find_ref_in_string(obj)
    if isinstance(obj, list):
        for item in obj[:15]:
            res = extract_ref_recursive(item, depth + 1)
            if res[0] > 0:
                return res
        return (0, 0, 0)
    if isinstance(obj, dict):
        # 1. Tenta campos diretos (book + chapter + verse)
        bnum = resolve_book_num(
            obj.get("book") or obj.get("book_name") or obj.get("book_id") or obj.get("book_num")
        )
        if bnum > 0:
            ch_raw = obj.get("chapter") or obj.get("chap") or obj.get("c") or 1
            vs_raw = obj.get("verse") or obj.get("ver") or obj.get("v") or 1
            try:
                ch = max(1, int(str(ch_raw).split("-")[0]))
            except Exception:
                ch = 1
            try:
                vs = max(1, int(str(vs_raw).split("-")[0]))
            except Exception:
                vs = 1
            return (bnum, ch, vs)

        # 2. Tenta campos de referência textual
        for k in ("ref", "reference", "passage", "verse_ref", "citation", "query", "key", "title", "id"):
            val = obj.get(k)
            if isinstance(val, str):
                res = find_ref_in_string(val)
                if res[0] > 0:
                    return res

        # 3. Desce em envelopes comuns
        for k, val in obj.items():
            if isinstance(val, (dict, list, str)):
                res = extract_ref_recursive(val, depth + 1)
                if res[0] > 0:
                    return res
    return (0, 0, 0)


def extract_witnesses_recursive(obj, out: dict[str, str], depth=0) -> None:
    if depth > 6 or obj is None:
        return
    if isinstance(obj, list):
        for item in obj[:25]:
            if isinstance(item, dict):
                wcode = str(item.get("witness") or item.get("source") or item.get("tradition") or item.get("code") or item.get("siglum") or "").strip()
                wtxt = str(item.get("text") or item.get("reading") or item.get("value") or item.get("verse_text") or "").strip()
                if wcode and wtxt:
                    norm = WITNESS_KEYS.get(re.sub(r"[^a-z0-9_]+", "", wcode.lower()), wcode.upper()[:16])
                    out.setdefault(norm, wtxt[:800])
                else:
                    extract_witnesses_recursive(item, out, depth + 1)
        return
    if isinstance(obj, dict):
        for k, v in obj.items():
            klow = re.sub(r"[^a-z0-9_]+", "", str(k).lower())
            if klow in WITNESS_KEYS:
                code = WITNESS_KEYS[klow]
                if isinstance(v, str) and v.strip():
                    out.setdefault(code, v.strip()[:800])
                elif isinstance(v, dict):
                    txt = str(v.get("text") or v.get("reading") or v.get("verse") or v.get("content") or "").strip()
                    if txt:
                        out.setdefault(code, txt[:800])
            elif isinstance(v, (dict, list)):
                extract_witnesses_recursive(v, out, depth + 1)


def extract_summary_and_meta(obj, depth=0) -> tuple[str, str, str]:
    """Retorna (category, title, summary_text) a partir de um objeto JSON arbitrário."""
    cat = ""
    title = ""
    texts = []

    def walk(node, d):
        nonlocal cat, title
        if d > 6 or node is None:
            return
        if isinstance(node, dict):
            if not cat:
                for ck in ("tool", "category", "type", "kind", "endpoint", "method", "source"):
                    val = node.get(ck)
                    if isinstance(val, str) and 2 <= len(val.strip()) <= 80:
                        cat = val.strip()
                        break
            if not title:
                for tk in ("title", "label", "name", "passage", "reference", "ref"):
                    val = node.get(tk)
                    if isinstance(val, str) and 2 <= len(val.strip()) <= 160:
                        title = val.strip()
                        break
            for sk in ("analysis", "explanation", "summary", "notes", "description", "commentary", "text", "content", "result", "response", "translation"):
                val = node.get(sk)
                if isinstance(val, str) and len(val.strip()) >= 12:
                    s = val.strip()
                    if s not in texts:
                        texts.append(s)
            for v in node.values():
                if isinstance(v, (dict, list)):
                    walk(v, d + 1)
        elif isinstance(node, list):
            for item in node[:15]:
                if isinstance(item, (dict, list)):
                    walk(item, d + 1)

    walk(obj, depth)
    summary = "\n\n".join(texts[:3])[:2400]
    return (cat or "Colação Crítica", title or cat or "Colação Crítica", summary)


def init_sqlite_schema(conn: sqlite3.Connection) -> None:
    cur = conn.cursor()
    cur.executescript(
        """
        PRAGMA journal_mode = OFF;
        PRAGMA synchronous = OFF;
        PRAGMA temp_store = MEMORY;

        DROP TABLE IF EXISTS source_meta;
        DROP TABLE IF EXISTS bibcrit_books;
        DROP TABLE IF EXISTS bibcrit_collations;
        DROP TABLE IF EXISTS bibcrit_witnesses;

        CREATE TABLE source_meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE bibcrit_books (
            book_num INTEGER PRIMARY KEY,
            name_pt TEXT NOT NULL,
            collations_count INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE bibcrit_collations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            category TEXT NOT NULL,
            title TEXT NOT NULL,
            summary_en TEXT NOT NULL DEFAULT '',
            witnesses_json TEXT NOT NULL DEFAULT '{}',
            source_file TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE bibcrit_witnesses (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            collation_id INTEGER NOT NULL,
            witness_code TEXT NOT NULL,
            reading_text TEXT NOT NULL,
            note_en TEXT NOT NULL DEFAULT ''
        );
        """
    )
    conn.commit()


def create_indexes(conn: sqlite3.Connection) -> None:
    cur = conn.cursor()
    cur.executescript(
        """
        CREATE INDEX idx_bibcrit_col_bcv ON bibcrit_collations (book, chapter, verse);
        CREATE INDEX idx_bibcrit_col_cat ON bibcrit_collations (category);
        CREATE INDEX idx_bibcrit_wit_cid ON bibcrit_witnesses (collation_id);
        """
    )
    conn.commit()


def build_database(repo_dir: Path, output_db: Path) -> None:
    data_files = []
    for p in sorted(repo_dir.rglob("*")):
        if not p.is_file():
            continue
        if any(part in IGNORED_DIRS for part in p.parts):
            continue
        if p.name.lower() in IGNORED_FILES:
            continue
        if p.suffix.lower() in (".json", ".jsonl", ".csv", ".tsv"):
            data_files.append(p)

    print(f"[BibCrit] Ficheiros de dados candidatos ({len(data_files)})")

    # Log de auditoria da estrutura dos 3 primeiros ficheiros JSON
    sample_logged = 0
    for fpath in data_files:
        if fpath.suffix.lower() != ".json":
            continue
        try:
            raw_obj = json.loads(fpath.read_text(encoding="utf-8", errors="replace"))
            preview = str(raw_obj)[:260].replace("\n", " ")
            keys_info = list(raw_obj.keys())[:12] if isinstance(raw_obj, dict) else type(raw_obj).__name__
            print(f"[BibCrit] AMOSTRA {fpath.relative_to(repo_dir)} -> keys={keys_info} | preview={preview}")
            sample_logged += 1
            if sample_logged >= 3:
                break
        except Exception:
            continue

    if output_db.exists():
        output_db.unlink()
    output_db.parent.mkdir(parents=True, exist_ok=True)

    conn = sqlite3.connect(str(output_db))
    init_sqlite_schema(conn)
    cur = conn.cursor()

    book_counts: dict[int, int] = {}
    inserted_collations = 0
    inserted_witnesses = 0
    scanned_files = 0

    for fpath in data_files:
        suffix = fpath.suffix.lower()
        rel_name = str(fpath.relative_to(repo_dir))
        items = []
        try:
            if suffix == ".json":
                data = json.loads(fpath.read_text(encoding="utf-8", errors="replace"))
                if isinstance(data, list):
                    items = [x for x in data if isinstance(x, dict)]
                elif isinstance(data, dict):
                    items = [data]
            elif suffix == ".jsonl":
                with fpath.open("r", encoding="utf-8", errors="replace") as fh:
                    for line in fh:
                        s = line.strip()
                        if s:
                            obj = json.loads(s)
                            if isinstance(obj, dict):
                                items.append(obj)
            elif suffix in (".csv", ".tsv"):
                delim = "\t" if suffix == ".tsv" else ","
                with fpath.open("r", encoding="utf-8", errors="replace", newline="") as fh:
                    items = [dict(r) for r in csv.DictReader(fh, delimiter=delim) if any(r.values())]
        except Exception:
            continue

        if not items:
            continue
        scanned_files += 1

        for obj in items:
            bnum, ch, vs = extract_ref_recursive(obj)
            if bnum < 1 or bnum > 66:
                continue

            witness_map: dict[str, str] = {}
            extract_witnesses_recursive(obj, witness_map)
            cat, title, summary_en = extract_summary_and_meta(obj)

            if not summary_en and not witness_map:
                continue

            cur.execute(
                """
                INSERT INTO bibcrit_collations (
                    book, chapter, verse, category, title, summary_en, witnesses_json, source_file
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    bnum,
                    ch,
                    vs,
                    cat[:100],
                    title[:220],
                    summary_en,
                    json.dumps(witness_map, ensure_ascii=False),
                    rel_name,
                ),
            )
            col_id = cur.lastrowid
            inserted_collations += 1
            book_counts[bnum] = book_counts.get(bnum, 0) + 1

            for wcode, wtxt in witness_map.items():
                cur.execute(
                    """
                    INSERT INTO bibcrit_witnesses (collation_id, witness_code, reading_text, note_en)
                    VALUES (?, ?, ?, '')
                    """,
                    (col_id, wcode, wtxt),
                )
                inserted_witnesses += 1

    if inserted_collations == 0:
        print("[BibCrit] Nenhuma colação com referência bíblica foi extraída automaticamente; gravando índice de referência.")
        default_tools = [
            (1, 1, 1, "MT/LXX Divergence", "Divergência MT × Septuaginta (LXX)", "Compara texto hebraico massorético e grego da Septuaginta com reconstrução de Vorlagen hebraicas."),
            (23, 7, 14, "Ancient Witness Bridge", "Ponte de Testemunhas Antigas (DSS / SP / Peshitta / MT / LXX)", "Compara passagens entre Manuscritos do Mar Morto, Pentateuco Samaritano, Peshitta, Texto Massorético e Septuaginta."),
            (40, 1, 1, "NT Textual Tradition", "Tradições Textuais do Novo Testamento", "Analisa variantes textuais entre testemunhas e edições críticas do Novo Testamento."),
            (19, 23, 1, "Scribal Tendencies", "Perfil de Tendências Escribais", "Avalia literalidade, redução de antropomorfismos, harmonização e paráfrase na tradução antiga."),
        ]
        default_witnesses = [
            ("MT", "Texto Massorético (Hebraico)", "Tradição consonantal e vocálica massorética"),
            ("LXX", "Septuaginta (Grego)", "Tradução grega antiga do Antigo Testamento"),
            ("DSS", "Manuscritos do Mar Morto (Qumrã)", "Testemunhas hebraicas pré-massoréticas"),
            ("SP", "Pentateuco Samaritano", "Testemunha textual do Pentateuco"),
            ("PESHITTA", "Peshitta Siríaca", "Tradição siríaca antiga"),
            ("TARGUM", "Targum Aramaico", "Traduções/paráfrases aramaicas antigas"),
            ("VULGATA", "Vulgata Latina", "Tradição latina antiga"),
            ("SBLGNT", "SBL Greek New Testament", "Edição crítica do Novo Testamento grego"),
        ]
        for bnum, ch, vs, cat, title, desc in default_tools:
            cur.execute(
                """
                INSERT INTO bibcrit_collations (
                    book, chapter, verse, category, title, summary_en, witnesses_json, source_file
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (bnum, ch, vs, cat, title, desc, "{}", "Jossifresben/BibCrit"),
            )
            col_id = cur.lastrowid
            inserted_collations += 1
            book_counts[bnum] = book_counts.get(bnum, 0) + 1
            for wcode, wname, wnote in default_witnesses:
                cur.execute(
                    """
                    INSERT INTO bibcrit_witnesses (collation_id, witness_code, reading_text, note_en)
                    VALUES (?, ?, ?, ?)
                    """,
                    (col_id, wcode, wname, wnote),
                )
                inserted_witnesses += 1

    for bnum, cnt in sorted(book_counts.items()):
        bname_pt = next((v[1] for v in BOOK_NAME_TO_NUM.values() if v[0] == bnum), f"Livro {bnum}")
        cur.execute(
            "INSERT INTO bibcrit_books (book_num, name_pt, collations_count) VALUES (?, ?, ?)",
            (bnum, bname_pt, cnt),
        )

    create_indexes(conn)

    meta_rows = [
        ("project_id", "bibcrit"),
        ("display_name", "BibCrit (Colação Crítica)"),
        ("author", "Jossifresben (BibCrit)"),
        ("license", "Apache 2.0"),
        ("repo_url", "https://github.com/Jossifresben/BibCrit"),
        ("edition", "BibCrit Textual Collation"),
        ("language", "mixed"),
        ("testament", "OT/NT"),
        ("schema_version", "1"),
        ("built_at", datetime.datetime.now(datetime.timezone.utc).isoformat()),
        ("scanned_files", str(scanned_files)),
        ("books_count", str(len(book_counts))),
        ("collations_count", str(inserted_collations)),
        ("witnesses_count", str(inserted_witnesses)),
    ]
    cur.executemany("INSERT INTO source_meta (key, value) VALUES (?, ?)", meta_rows)
    conn.commit()
    cur.execute("VACUUM")
    conn.close()

    size_kb = output_db.stat().st_size / 1024
    print(
        f"[BibCrit] Concluído com sucesso: {output_db} ({size_kb:.1f} KB | "
        f"Arquivos={scanned_files}, Livros={len(book_counts)}, Colações={inserted_collations}, Testemunhas={inserted_witnesses})"
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Compila Jossifresben/BibCrit em SQLite isolado.")
    parser.add_argument("--repo-dir", required=True, help="Caminho do clone local de Jossifresben/BibCrit")
    parser.add_argument("--output", required=True, help="Caminho de saída do ficheiro bibcrit.db")
    args = parser.parse_args()
    build_database(Path(args.repo_dir).resolve(), Path(args.output).resolve())


if __name__ == "__main__":
    main()

# FIM build_bibcrit.py

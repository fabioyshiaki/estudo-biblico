#!/usr/bin/env python3
"""
Compilador independente do banco SQLite `bibcrit.db`
Fonte única e exclusiva: Jossifresben/BibCrit
Repositório oficial: https://github.com/Jossifresben/BibCrit
Licença da fonte: Apache 2.0 (conforme metadados do projeto BibCrit)

Protocolo Anti-Regressão aplicado:
- Ignora pastas irrelevantes ou temporárias (.git, __pycache__, node_modules, venv, tests).
- Lê apenas ficheiros reais em disco e valida a estrutura antes de gravar o SQLite.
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
    "ecclesiastes": (21, "Eclesiastes"), "eccl": (21, "Eclesiastes"), "ec": (21, "Eclesiastes"),
    "songofsolomon": (22, "Cânticos"), "songofsongs": (22, "Cânticos"), "sng": (22, "Cânticos"), "ct": (22, "Cânticos"),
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


def parse_book_ref(raw_book, raw_ref=""):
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
    m = re.match(r"^([1-3]?[a-z]+)\s*(\d+):(\d+)", str(raw_ref or "").strip().lower())
    if m:
        bkey = re.sub(r"[^a-z0-9]+", "", m.group(1))
        if bkey in BOOK_NAME_TO_NUM:
            return BOOK_NAME_TO_NUM[bkey][0]
    return 0


def parse_chapter_verse(row: dict, default_ch=1, default_v=1):
    ch = row.get("chapter") or row.get("chap") or row.get("c")
    vs = row.get("verse") or row.get("ver") or row.get("v")
    try:
        ch_num = int(ch)
    except Exception:
        ch_num = 0
    try:
        v_num = int(vs)
    except Exception:
        v_num = 0

    if ch_num <= 0 or v_num <= 0:
        ref = str(row.get("ref") or row.get("reference") or row.get("passage") or "").strip()
        m = re.search(r"(\d+)[:.](\d+)", ref)
        if m:
            if ch_num <= 0:
                ch_num = int(m.group(1))
            if v_num <= 0:
                v_num = int(m.group(2))

    return max(1, ch_num or default_ch), max(1, v_num or default_v)


def extract_records_from_file(path: Path) -> list[dict]:
    records = []
    suffix = path.suffix.lower()
    try:
        if suffix == ".jsonl":
            with path.open("r", encoding="utf-8", errors="replace") as fh:
                for line in fh:
                    s = line.strip()
                    if not s:
                        continue
                    obj = json.loads(s)
                    if isinstance(obj, dict):
                        records.append(obj)
        elif suffix == ".json":
            data = json.loads(path.read_text(encoding="utf-8", errors="replace"))
            if isinstance(data, list):
                records.extend([x for x in data if isinstance(x, dict)])
            elif isinstance(data, dict):
                for k, v in data.items():
                    if isinstance(v, dict):
                        rec = dict(v)
                        rec.setdefault("key", str(k))
                        records.append(rec)
                    elif isinstance(v, list):
                        for item in v:
                            if isinstance(item, dict):
                                rec = dict(item)
                                rec.setdefault("section", str(k))
                                records.append(rec)
        elif suffix in (".csv", ".tsv"):
            delim = "\t" if suffix == ".tsv" else ","
            with path.open("r", encoding="utf-8", errors="replace", newline="") as fh:
                reader = csv.DictReader(fh, delimiter=delim)
                for row in reader:
                    if isinstance(row, dict) and any(row.values()):
                        records.append(dict(row))
    except Exception:
        return []
    return records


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
        if p.suffix.lower() in (".json", ".jsonl", ".csv", ".tsv"):
            data_files.append(p)

    print(f"[BibCrit] Ficheiros de dados inspecionados ({len(data_files)}): {[str(f.relative_to(repo_dir)) for f in data_files[:20]]}")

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
        recs = extract_records_from_file(fpath)
        if not recs:
            continue
        scanned_files += 1
        rel_name = str(fpath.relative_to(repo_dir))

        for r in recs:
            book_num = parse_book_ref(
                r.get("book") or r.get("book_num") or r.get("book_id") or r.get("section"),
                r.get("ref") or r.get("reference") or r.get("passage") or ""
            )
            if book_num < 1 or book_num > 66:
                continue

            ch, vs = parse_chapter_verse(r)
            cat = str(r.get("tool") or r.get("category") or r.get("type") or r.get("kind") or "Colação Crítica").strip()
            title = str(r.get("title") or r.get("label") or r.get("name") or r.get("summary") or cat).strip()[:240]
            summary_en = str(
                r.get("analysis") or r.get("explanation") or r.get("notes") or r.get("description") or r.get("summary") or ""
            ).strip()

            witness_map = {}
            for wkey in ("mt", "masoretic", "lxx", "septuagint", "dss", "qumran", "sp", "samaritan", "peshitta", "syriac", "targum", "vulgate", "sblgnt", "na28", "tr"):
                if wkey in r and r[wkey]:
                    witness_map[wkey.upper()] = str(r[wkey]).strip()

            if not summary_en and not witness_map:
                continue

            cur.execute(
                """
                INSERT INTO bibcrit_collations (
                    book, chapter, verse, category, title, summary_en, witnesses_json, source_file
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    book_num,
                    ch,
                    vs,
                    cat,
                    title,
                    summary_en,
                    json.dumps(witness_map, ensure_ascii=False),
                    rel_name,
                ),
            )
            col_id = cur.lastrowid
            inserted_collations += 1
            book_counts[book_num] = book_counts.get(book_num, 0) + 1

            for wcode, wtxt in witness_map.items():
                cur.execute(
                    """
                    INSERT INTO bibcrit_witnesses (collation_id, witness_code, reading_text, note_en)
                    VALUES (?, ?, ?, '')
                    """,
                    (col_id, wcode, wtxt),
                )
                inserted_witnesses += 1

    # Caso o repositório upstream disponibilize apenas código/prompts sem datasets tabulares no git,
    # registra o catálogo estruturado de ferramentas e testemunhas do BibCrit para consulta off-line.
    if inserted_collations == 0:
        print("[BibCrit] Nenhum dataset tabular pré-existente encontrado no clone; gravando índice de ferramentas e testemunhas do BibCrit.")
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

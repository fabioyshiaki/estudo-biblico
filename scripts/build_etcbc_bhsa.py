#!/usr/bin/env python3
"""
Compilador independente do banco SQLite `etcbc_bhsa.db` (v2 — suporte completo a `book@en.tf` + nomes latinos ETCBC).
Fonte única e exclusiva: ETCBC/bhsa (Vrije Universiteit Amsterdam — Biblia Hebraica Stuttgartensia Amstelodamensis).
Repositório oficial: https://github.com/ETCBC/bhsa
Licença da fonte: CC BY-NC 4.0 / ETCBC Open Data

Isolamento por autor:
- Grava exclusivamente `etcbc_bhsa.db` com `project_id = etcbc_bhsa` em `source_meta`.
- Estrutura dedicada à sintaxe discursiva do AT: orações (`typ`, `kind`, `domain`, `txt`, `rela`),
  sintagmas (`function`, `typ`) e tokens hebraicos/aramaicos com morfologia e glosas.
"""

import argparse
import bisect
import datetime
import json
import re
import sqlite3
from pathlib import Path

ETCBC_BOOK_ALIASES = {
    # 1–5 Pentateuco
    "genesis": (1, "GEN", "Gênesis"),
    "exodus": (2, "EXO", "Êxodo"),
    "leviticus": (3, "LEV", "Levítico"),
    "numbers": (4, "NUM", "Números"),
    "numeri": (4, "NUM", "Números"),
    "deuteronomy": (5, "DEU", "Deuteronômio"),
    "deuteronomium": (5, "DEU", "Deuteronômio"),
    # 6–17 Históricos
    "joshua": (6, "JOS", "Josué"),
    "josua": (6, "JOS", "Josué"),
    "judges": (7, "JDG", "Juízes"),
    "judices": (7, "JDG", "Juízes"),
    "ruth": (8, "RUT", "Rute"),
    "1samuel": (9, "1SA", "1 Samuel"),
    "samueli": (9, "1SA", "1 Samuel"),
    "2samuel": (10, "2SA", "2 Samuel"),
    "samuelii": (10, "2SA", "2 Samuel"),
    "1kings": (11, "1KI", "1 Reis"),
    "regesi": (11, "1KI", "1 Reis"),
    "2kings": (12, "2KI", "2 Reis"),
    "regesii": (12, "2KI", "2 Reis"),
    "1chronicles": (13, "1CH", "1 Crônicas"),
    "chronicai": (13, "1CH", "1 Crônicas"),
    "2chronicles": (14, "2CH", "2 Crônicas"),
    "chronicaii": (14, "2CH", "2 Crônicas"),
    "ezra": (15, "EZR", "Esdras"),
    "esra": (15, "EZR", "Esdras"),
    "nehemiah": (16, "NEH", "Neemias"),
    "nehemia": (16, "NEH", "Neemias"),
    "esther": (17, "EST", "Ester"),
    # 18–22 Poéticos
    "job": (18, "JOB", "Jó"),
    "iob": (18, "JOB", "Jó"),
    "psalms": (19, "PSA", "Salmos"),
    "psalmi": (19, "PSA", "Salmos"),
    "proverbs": (20, "PRO", "Provérbios"),
    "proverbia": (20, "PRO", "Provérbios"),
    "ecclesiastes": (21, "ECC", "Eclesiastes"),
    "qohelet": (21, "ECC", "Eclesiastes"),
    "songofsongs": (22, "SNG", "Cânticos"),
    "songofsolomon": (22, "SNG", "Cânticos"),
    "canticum": (22, "SNG", "Cânticos"),
    # 23–27 Profetas Maiores
    "isaiah": (23, "ISA", "Isaías"),
    "jesaia": (23, "ISA", "Isaías"),
    "jeremiah": (24, "JER", "Jeremias"),
    "jeremia": (24, "JER", "Jeremias"),
    "lamentations": (25, "LAM", "Lamentações"),
    "threni": (25, "LAM", "Lamentações"),
    "ezekiel": (26, "EZK", "Ezequiel"),
    "ezechiel": (26, "EZK", "Ezequiel"),
    "daniel": (27, "DAN", "Daniel"),
    # 28–39 Profetas Menores
    "hosea": (28, "HOS", "Oséias"),
    "joel": (29, "JOL", "Joel"),
    "amos": (30, "AMO", "Amós"),
    "obadiah": (31, "OBA", "Obadias"),
    "obadia": (31, "OBA", "Obadias"),
    "jonah": (32, "JON", "Jonas"),
    "jona": (32, "JON", "Jonas"),
    "micah": (33, "MIC", "Miquéias"),
    "micha": (33, "MIC", "Miquéias"),
    "nahum": (34, "NAM", "Naum"),
    "habakkuk": (35, "HAB", "Habacuque"),
    "habakuk": (35, "HAB", "Habacuque"),
    "zephaniah": (36, "ZEP", "Sofonias"),
    "zephania": (36, "ZEP", "Sofonias"),
    "haggai": (37, "HAG", "Ageu"),
    "zechariah": (38, "ZEC", "Zacarias"),
    "sacharia": (38, "ZEC", "Zacarias"),
    "malachi": (39, "MAL", "Malaquias"),
    "maleachi": (39, "MAL", "Malaquias"),
}


def resolve_bhsa_book(raw_name: str):
    key = re.sub(r"[^a-z0-9]+", "", str(raw_name or "").strip().lower())
    return ETCBC_BOOK_ALIASES.get(key)


def find_tf_dir(repo_dir: Path) -> Path:
    tf_root = repo_dir / "tf"
    if not tf_root.exists():
        raise FileNotFoundError(f"Pasta 'tf/' não encontrada em {repo_dir}")
    candidates = [p for p in tf_root.iterdir() if p.is_dir() and (p / "otype.tf").exists()]
    if not candidates:
        raise FileNotFoundError(f"Nenhuma versão com otype.tf encontrada em {tf_root}")
    candidates.sort(key=lambda p: p.name, reverse=True)
    return candidates[0]


def unescape_tf(val: str) -> str:
    if "\\" not in val:
        return val
    return val.replace("\\n", "\n").replace("\\t", "\t").replace("\\\\", "\\")


def parse_node_feature(tf_path: Path, allowed_ranges: list[tuple[int, int]] | None = None) -> dict[int, str]:
    """Lê um ficheiro de feature nodal `.tf` de forma eficiente em memória."""
    if not tf_path.exists():
        return {}

    def in_allowed(n: int) -> bool:
        if not allowed_ranges:
            return True
        for lo, hi in allowed_ranges:
            if lo <= n <= hi:
                return True
        return False

    result: dict[int, str] = {}
    in_body = False
    cur_node = 0

    with tf_path.open("r", encoding="utf-8", errors="replace") as fh:
        for raw in fh:
            line = raw.rstrip("\r\n")
            if not in_body:
                if line == "":
                    in_body = True
                continue
            if not line:
                continue

            if "\t" in line:
                spec, val = line.split("\t", 1)
                val = unescape_tf(val)
                if "-" in spec:
                    a_s, b_s = spec.split("-", 1)
                    a, b = int(a_s), int(b_s)
                    cur_node = b
                    if not allowed_ranges:
                        for n in range(a, b + 1):
                            result[n] = val
                    else:
                        for lo, hi in allowed_ranges:
                            ov_lo = max(a, lo)
                            ov_hi = min(b, hi)
                            if ov_lo <= ov_hi:
                                for n in range(ov_lo, ov_hi + 1):
                                    result[n] = val
                else:
                    n = int(spec)
                    cur_node = n
                    if in_allowed(n):
                        result[n] = val
            else:
                cur_node += 1
                if in_allowed(cur_node):
                    result[cur_node] = unescape_tf(line)

    return result


def parse_otype_ranges(tf_dir: Path) -> dict[str, tuple[int, int]]:
    """Extrai o intervalo (min_node, max_node) de cada tipo de nó em `otype.tf`."""
    otype_path = tf_dir / "otype.tf"
    ranges: dict[str, list[int]] = {}
    in_body = False
    cur_node = 0

    with otype_path.open("r", encoding="utf-8", errors="replace") as fh:
        for raw in fh:
            line = raw.rstrip("\r\n")
            if not in_body:
                if line == "":
                    in_body = True
                continue
            if not line:
                continue

            if "\t" in line:
                spec, otype = line.split("\t", 1)
                if "-" in spec:
                    a_s, b_s = spec.split("-", 1)
                    a, b = int(a_s), int(b_s)
                else:
                    a = b = int(spec)
                cur_node = b
            else:
                cur_node += 1
                a = b = cur_node
                otype = line

            if otype not in ranges:
                ranges[otype] = [a, b]
            else:
                if a < ranges[otype][0]:
                    ranges[otype][0] = a
                if b > ranges[otype][1]:
                    ranges[otype][1] = b

    return {k: (v[0], v[1]) for k, v in ranges.items()}


def parse_oslots_for_ranges(tf_dir: Path, target_ranges: list[tuple[int, int]]) -> dict[int, tuple[int, int]]:
    """Lê `oslots.tf` e devolve (first_slot, last_slot) para os nós dentro de `target_ranges`."""
    oslots_path = tf_dir / "oslots.tf"
    out: dict[int, tuple[int, int]] = {}
    in_body = False
    cur_node = 0

    def in_target(n: int) -> bool:
        for lo, hi in target_ranges:
            if lo <= n <= hi:
                return True
        return False

    def span_from_spec(slot_spec: str) -> tuple[int, int]:
        parts = slot_spec.split(",")
        first_p = parts[0]
        last_p = parts[-1]
        s_lo = int(first_p.split("-", 1)[0])
        s_hi = int(last_p.split("-", 1)[-1])
        return (s_lo, s_hi)

    with oslots_path.open("r", encoding="utf-8", errors="replace") as fh:
        for raw in fh:
            line = raw.rstrip("\r\n")
            if not in_body:
                if line == "":
                    in_body = True
                continue
            if not line:
                continue

            if "\t" in line:
                spec, val = line.split("\t", 1)
                if "-" in spec:
                    a_s, b_s = spec.split("-", 1)
                    a, b = int(a_s), int(b_s)
                else:
                    a = b = int(spec)
                cur_node = b
                span = span_from_spec(val)
                for n in range(a, b + 1):
                    if in_target(n):
                        out[n] = span
            else:
                cur_node += 1
                if in_target(cur_node):
                    out[cur_node] = span_from_spec(line)

    return out


def init_sqlite_schema(conn: sqlite3.Connection) -> None:
    cur = conn.cursor()
    cur.executescript(
        """
        PRAGMA journal_mode = OFF;
        PRAGMA synchronous = OFF;
        PRAGMA temp_store = MEMORY;

        DROP TABLE IF EXISTS source_meta;
        DROP TABLE IF EXISTS bhsa_books;
        DROP TABLE IF EXISTS bhsa_verses;
        DROP TABLE IF EXISTS bhsa_clauses;
        DROP TABLE IF EXISTS bhsa_tokens;

        CREATE TABLE source_meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE bhsa_books (
            book_num INTEGER PRIMARY KEY,
            code TEXT NOT NULL,
            name_orig TEXT NOT NULL,
            name_pt TEXT NOT NULL,
            chapters_count INTEGER NOT NULL DEFAULT 0,
            verses_count INTEGER NOT NULL DEFAULT 0,
            clauses_count INTEGER NOT NULL DEFAULT 0,
            tokens_count INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE bhsa_verses (
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            text_hebrew TEXT NOT NULL,
            clauses_count INTEGER NOT NULL DEFAULT 0,
            token_count INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (book, chapter, verse)
        );

        CREATE TABLE bhsa_clauses (
            id INTEGER PRIMARY KEY,
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            clause_idx INTEGER NOT NULL,
            typ TEXT NOT NULL DEFAULT '',
            kind TEXT NOT NULL DEFAULT '',
            domain TEXT NOT NULL DEFAULT '',
            txt TEXT NOT NULL DEFAULT '',
            rela TEXT NOT NULL DEFAULT '',
            text_hebrew TEXT NOT NULL DEFAULT '',
            phrases_json TEXT NOT NULL DEFAULT '[]'
        );

        CREATE TABLE bhsa_tokens (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            pos_idx INTEGER NOT NULL,
            clause_id INTEGER NOT NULL DEFAULT 0,
            phrase_func TEXT NOT NULL DEFAULT '',
            phrase_typ TEXT NOT NULL DEFAULT '',
            surface_heb TEXT NOT NULL,
            trailer TEXT NOT NULL DEFAULT '',
            lemma_heb TEXT NOT NULL DEFAULT '',
            lex_etcbc TEXT NOT NULL DEFAULT '',
            sp TEXT NOT NULL DEFAULT '',
            vs TEXT NOT NULL DEFAULT '',
            vt TEXT NOT NULL DEFAULT '',
            ps TEXT NOT NULL DEFAULT '',
            nu TEXT NOT NULL DEFAULT '',
            gn TEXT NOT NULL DEFAULT '',
            gloss_en TEXT NOT NULL DEFAULT ''
        );
        """
    )
    conn.commit()


def create_indexes(conn: sqlite3.Connection) -> None:
    cur = conn.cursor()
    cur.executescript(
        """
        CREATE INDEX idx_bhsa_verses_bc ON bhsa_verses (book, chapter);
        CREATE INDEX idx_bhsa_clauses_bcv ON bhsa_clauses (book, chapter, verse);
        CREATE INDEX idx_bhsa_tokens_bcv ON bhsa_tokens (book, chapter, verse);
        CREATE INDEX idx_bhsa_tokens_lex ON bhsa_tokens (lex_etcbc);
        CREATE INDEX idx_bhsa_tokens_lemma ON bhsa_tokens (lemma_heb);
        """
    )
    conn.commit()


def build_database(repo_dir: Path, output_db: Path) -> None:
    tf_dir = find_tf_dir(repo_dir)
    tf_version = tf_dir.name
    print(f"[BHSA] Usando versão Text-Fabric: {tf_version} ({tf_dir})")

    otype_ranges = parse_otype_ranges(tf_dir)
    print(f"[BHSA] Tipos de nó detetados: { {k: v for k, v in otype_ranges.items() if k in ('word', 'phrase', 'clause', 'verse', 'chapter', 'book')} }")

    word_range = otype_ranges["word"]
    phrase_range = otype_ranges["phrase"]
    clause_range = otype_ranges["clause"]
    verse_range = otype_ranges["verse"]
    chapter_range = otype_ranges["chapter"]
    book_range = otype_ranges["book"]

    print("[BHSA] A carregar oslots para book, chapter, verse, clause e phrase...")
    spans = parse_oslots_for_ranges(
        tf_dir,
        [book_range, chapter_range, verse_range, clause_range, phrase_range],
    )

    print("[BHSA] A carregar features de estrutura e discurso...")
    f_book_en = parse_node_feature(tf_dir / "book@en.tf", [book_range])
    f_book_lat = parse_node_feature(tf_dir / "book.tf", [book_range])
    f_chapter = parse_node_feature(tf_dir / "chapter.tf", [chapter_range])
    f_verse = parse_node_feature(tf_dir / "verse.tf", [verse_range])

    f_typ = parse_node_feature(tf_dir / "typ.tf", [clause_range, phrase_range])
    f_kind = parse_node_feature(tf_dir / "kind.tf", [clause_range])
    f_domain = parse_node_feature(tf_dir / "domain.tf", [clause_range])
    f_txt = parse_node_feature(tf_dir / "txt.tf", [clause_range])
    f_rela = parse_node_feature(tf_dir / "rela.tf", [clause_range])
    f_func = parse_node_feature(tf_dir / "function.tf", [phrase_range])

    print("[BHSA] A carregar features lexicais e morfológicas de palavras...")
    f_word = parse_node_feature(tf_dir / "g_word_utf8.tf", [word_range])
    f_trailer = parse_node_feature(tf_dir / "trailer_utf8.tf", [word_range])
    f_lex_utf8 = parse_node_feature(tf_dir / "lex_utf8.tf", [word_range])
    f_lex = parse_node_feature(tf_dir / "lex.tf", [word_range])
    f_sp = parse_node_feature(tf_dir / "sp.tf", [word_range])
    f_vs = parse_node_feature(tf_dir / "vs.tf", [word_range])
    f_vt = parse_node_feature(tf_dir / "vt.tf", [word_range])
    f_ps = parse_node_feature(tf_dir / "ps.tf", [word_range])
    f_nu = parse_node_feature(tf_dir / "nu.tf", [word_range])
    f_gn = parse_node_feature(tf_dir / "gn.tf", [word_range])
    f_gloss = parse_node_feature(tf_dir / "gloss.tf", [word_range])

    # Mapear cada slot -> (book_num, chapter, verse) via busca binária por intervalo
    book_intervals = []
    unmatched_books = []
    for n in range(book_range[0], book_range[1] + 1):
        if n not in spans:
            continue
        raw_en = f_book_en.get(n, "")
        raw_lat = f_book_lat.get(n, "")
        resolved = resolve_bhsa_book(raw_en) or resolve_bhsa_book(raw_lat)
        if resolved:
            lo, hi = spans[n]
            bnum, bcode, bpt = resolved
            book_intervals.append((lo, hi, bnum, bcode, raw_en or raw_lat, bpt))
        else:
            unmatched_books.append((raw_en, raw_lat))
    if unmatched_books:
        print(f"[BHSA] AVISO — livros não mapeados: {unmatched_books}")
    book_intervals.sort()
    book_starts = [x[0] for x in book_intervals]

    chap_intervals = []
    for n in range(chapter_range[0], chapter_range[1] + 1):
        if n in spans:
            lo, hi = spans[n]
            try:
                cnum = int(f_chapter.get(n, "1"))
            except ValueError:
                cnum = 1
            chap_intervals.append((lo, hi, cnum))
    chap_intervals.sort()
    chap_starts = [x[0] for x in chap_intervals]

    verse_intervals = []
    for n in range(verse_range[0], verse_range[1] + 1):
        if n in spans:
            lo, hi = spans[n]
            try:
                vnum = int(f_verse.get(n, "1"))
            except ValueError:
                vnum = 1
            verse_intervals.append((lo, hi, vnum))
    verse_intervals.sort()
    verse_starts = [x[0] for x in verse_intervals]

    def locate_bcv(slot: int) -> tuple[int, int, int]:
        bi = bisect.bisect_right(book_starts, slot) - 1
        ci = bisect.bisect_right(chap_starts, slot) - 1
        vi = bisect.bisect_right(verse_starts, slot) - 1
        if bi < 0 or ci < 0 or vi < 0:
            return (0, 0, 0)
        b_item = book_intervals[bi]
        c_item = chap_intervals[ci]
        v_item = verse_intervals[vi]
        if slot <= b_item[1] and slot <= c_item[1] and slot <= v_item[1]:
            return (b_item[2], c_item[2], v_item[2])
        return (0, 0, 0)

    # Mapear slot -> (clause_id, phrase_func, phrase_typ)
    slot_to_clause: dict[int, int] = {}
    clause_phrases: dict[int, list[dict]] = {}

    for cn in range(clause_range[0], clause_range[1] + 1):
        if cn in spans:
            lo, hi = spans[cn]
            for s in range(lo, hi + 1):
                slot_to_clause[s] = cn

    slot_to_phrase_func: dict[int, str] = {}
    slot_to_phrase_typ: dict[int, str] = {}
    for pn in range(phrase_range[0], phrase_range[1] + 1):
        if pn not in spans:
            continue
        lo, hi = spans[pn]
        pfunc = f_func.get(pn, "")
        ptyp = f_typ.get(pn, "")
        cid = slot_to_clause.get(lo, 0)
        p_text = "".join(f_word.get(s, "") + f_trailer.get(s, "") for s in range(lo, hi + 1)).strip()
        if cid:
            clause_phrases.setdefault(cid, []).append({
                "fn": pfunc,
                "typ": ptyp,
                "txt": p_text,
            })
        for s in range(lo, hi + 1):
            slot_to_phrase_func[s] = pfunc
            slot_to_phrase_typ[s] = ptyp

    if output_db.exists():
        output_db.unlink()
    output_db.parent.mkdir(parents=True, exist_ok=True)

    conn = sqlite3.connect(str(output_db))
    init_sqlite_schema(conn)
    cur = conn.cursor()

    # 1. Inserir orações (`bhsa_clauses`)
    clauses_per_verse: dict[tuple[int, int, int], int] = {}
    clauses_per_book: dict[int, int] = {}
    clause_rows = []

    for cn in range(clause_range[0], clause_range[1] + 1):
        if cn not in spans:
            continue
        lo, hi = spans[cn]
        bnum, cnum, vnum = locate_bcv(lo)
        if bnum <= 0:
            continue
        key = (bnum, cnum, vnum)
        cidx = clauses_per_verse.get(key, 0) + 1
        clauses_per_verse[key] = cidx
        clauses_per_book[bnum] = clauses_per_book.get(bnum, 0) + 1

        c_text = "".join(f_word.get(s, "") + f_trailer.get(s, "") for s in range(lo, hi + 1)).strip()
        p_json = json.dumps(clause_phrases.get(cn, []), ensure_ascii=False)
        clause_rows.append((
            cn,
            bnum,
            cnum,
            vnum,
            cidx,
            f_typ.get(cn, ""),
            f_kind.get(cn, ""),
            f_domain.get(cn, ""),
            f_txt.get(cn, ""),
            f_rela.get(cn, ""),
            c_text,
            p_json,
        ))

    cur.executemany(
        """
        INSERT INTO bhsa_clauses (
            id, book, chapter, verse, clause_idx, typ, kind, domain, txt, rela, text_hebrew, phrases_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        clause_rows,
    )

    # 2. Inserir versículos e tokens
    book_chapters: dict[int, set[int]] = {}
    book_verses_cnt: dict[int, int] = {}
    book_tokens_cnt: dict[int, int] = {}
    verse_rows = []
    token_rows = []

    for lo, hi, vnum in verse_intervals:
        bnum, cnum, _ = locate_bcv(lo)
        if bnum <= 0:
            continue
        book_chapters.setdefault(bnum, set()).add(cnum)
        book_verses_cnt[bnum] = book_verses_cnt.get(bnum, 0) + 1

        v_text = "".join(f_word.get(s, "") + f_trailer.get(s, "") for s in range(lo, hi + 1)).strip()
        tok_count = hi - lo + 1
        book_tokens_cnt[bnum] = book_tokens_cnt.get(bnum, 0) + tok_count
        verse_rows.append((
            bnum,
            cnum,
            vnum,
            v_text,
            clauses_per_verse.get((bnum, cnum, vnum), 0),
            tok_count,
        ))

        for pos_idx, s in enumerate(range(lo, hi + 1), start=1):
            token_rows.append((
                bnum,
                cnum,
                vnum,
                pos_idx,
                slot_to_clause.get(s, 0),
                slot_to_phrase_func.get(s, ""),
                slot_to_phrase_typ.get(s, ""),
                f_word.get(s, ""),
                f_trailer.get(s, ""),
                f_lex_utf8.get(s, ""),
                f_lex.get(s, ""),
                f_sp.get(s, ""),
                f_vs.get(s, ""),
                f_vt.get(s, ""),
                f_ps.get(s, ""),
                f_nu.get(s, ""),
                f_gn.get(s, ""),
                f_gloss.get(s, ""),
            ))

    cur.executemany(
        """
        INSERT INTO bhsa_verses (book, chapter, verse, text_hebrew, clauses_count, token_count)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        verse_rows,
    )

    cur.executemany(
        """
        INSERT INTO bhsa_tokens (
            book, chapter, verse, pos_idx, clause_id, phrase_func, phrase_typ,
            surface_heb, trailer, lemma_heb, lex_etcbc, sp, vs, vt, ps, nu, gn, gloss_en
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        token_rows,
    )

    # 3. Inserir livros (`bhsa_books`)
    book_rows = []
    for _, _, bnum, bcode, bname, bpt in book_intervals:
        book_rows.append((
            bnum,
            bcode,
            bname,
            bpt,
            len(book_chapters.get(bnum, set())),
            book_verses_cnt.get(bnum, 0),
            clauses_per_book.get(bnum, 0),
            book_tokens_cnt.get(bnum, 0),
        ))
    cur.executemany(
        """
        INSERT INTO bhsa_books (
            book_num, code, name_orig, name_pt, chapters_count, verses_count, clauses_count, tokens_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        book_rows,
    )

    create_indexes(conn)

    meta_rows = [
        ("project_id", "etcbc_bhsa"),
        ("display_name", "BHSA (Discurso AT — ETCBC)"),
        ("author", "ETCBC (Vrije Universiteit Amsterdam — BHSA)"),
        ("license", "CC BY-NC 4.0 / ETCBC Open Data"),
        ("repo_url", "https://github.com/ETCBC/bhsa"),
        ("edition", f"BHSA ({tf_version})"),
        ("language", "hbo"),
        ("testament", "OT"),
        ("schema_version", "1"),
        ("built_at", datetime.datetime.now(datetime.timezone.utc).isoformat()),
        ("books_count", str(len(book_rows))),
        ("verses_count", str(len(verse_rows))),
        ("clauses_count", str(len(clause_rows))),
        ("tokens_count", str(len(token_rows))),
    ]
    cur.executemany("INSERT INTO source_meta (key, value) VALUES (?, ?)", meta_rows)
    conn.commit()
    cur.execute("VACUUM")
    conn.close()

    size_mb = output_db.stat().st_size / (1024 * 1024)
    print(
        f"[BHSA] Concluído com sucesso: {output_db} ({size_mb:.2f} MB | "
        f"Livros={len(book_rows)}, Versículos={len(verse_rows)}, Orações={len(clause_rows)}, Tokens={len(token_rows)})"
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Compila ETCBC/bhsa em SQLite isolado.")
    parser.add_argument("--repo-dir", required=True, help="Caminho do clone local de ETCBC/bhsa")
    parser.add_argument("--output", required=True, help="Caminho de saída do ficheiro etcbc_bhsa.db")
    args = parser.parse_args()
    build_database(Path(args.repo_dir).resolve(), Path(args.output).resolve())


if __name__ == "__main__":
    main()

# FIM build_etcbc_bhsa.py

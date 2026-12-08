#!/usr/bin/env python3
"""
Compilador independente do banco SQLite `opentext_nt.db` (v2 — suporte a `OpenText-org/GNT_annotation_v1.0`).
Fonte única e exclusiva: OpenText.org (McMaster Divinity College — Análise Sistêmico-Funcional do NT).
Repositório oficial: https://github.com/OpenText-org/GNT_annotation_v1.0
Licença da fonte: CC BY-SA 4.0 / OpenText.org

Isolamento por autor:
- Grava exclusivamente `opentext_nt.db` com `project_id = opentext_nt` em `source_meta`.
- Suporta o formato XML inline (`<unit type="cl">`, `<unit type="wg">`) bem como o formato
  clássico (`<cl>`, `<clause>`, `<wg>`, `<S>`, `<P>`, `<C>`, `<A>`, `<cj>`, `<add>`).
"""

import argparse
import datetime
import json
import re
import sqlite3
import xml.etree.ElementTree as ET
from pathlib import Path

NT_BOOK_ALIASES = {
    "matthew": (40, "MAT", "Mateus"), "matt": (40, "MAT", "Mateus"), "mat": (40, "MAT", "Mateus"), "mt": (40, "MAT", "Mateus"), "40": (40, "MAT", "Mateus"),
    "mark": (41, "MRK", "Marcos"), "mrk": (41, "MRK", "Marcos"), "mk": (41, "MRK", "Marcos"), "41": (41, "MRK", "Marcos"),
    "luke": (42, "LUK", "Lucas"), "luk": (42, "LUK", "Lucas"), "lk": (42, "LUK", "Lucas"), "42": (42, "LUK", "Lucas"),
    "john": (43, "JHN", "João"), "jhn": (43, "JHN", "João"), "jn": (43, "JHN", "João"), "43": (43, "JHN", "João"),
    "acts": (44, "ACT", "Atos"), "act": (44, "ACT", "Atos"), "44": (44, "ACT", "Atos"),
    "romans": (45, "ROM", "Romanos"), "rom": (45, "ROM", "Romanos"), "45": (45, "ROM", "Romanos"),
    "1corinthians": (46, "1CO", "1 Coríntios"), "1cor": (46, "1CO", "1 Coríntios"), "1co": (46, "1CO", "1 Coríntios"), "46": (46, "1CO", "1 Coríntios"),
    "2corinthians": (47, "2CO", "2 Coríntios"), "2cor": (47, "2CO", "2 Coríntios"), "2co": (47, "2CO", "2 Coríntios"), "47": (47, "2CO", "2 Coríntios"),
    "galatians": (48, "GAL", "Gálatas"), "gal": (48, "GAL", "Gálatas"), "48": (48, "GAL", "Gálatas"),
    "ephesians": (49, "EPH", "Efésios"), "eph": (49, "EPH", "Efésios"), "49": (49, "EPH", "Efésios"),
    "philippians": (50, "PHP", "Filipenses"), "phil": (50, "PHP", "Filipenses"), "php": (50, "PHP", "Filipenses"), "50": (50, "PHP", "Filipenses"),
    "colossians": (51, "COL", "Colossenses"), "col": (51, "COL", "Colossenses"), "51": (51, "COL", "Colossenses"),
    "1thessalonians": (52, "1TH", "1 Tessalonicenses"), "1thess": (52, "1TH", "1 Tessalonicenses"), "1th": (52, "1TH", "1 Tessalonicenses"), "52": (52, "1TH", "1 Tessalonicenses"),
    "2thessalonians": (53, "2TH", "2 Tessalonicenses"), "2thess": (53, "2TH", "2 Tessalonicenses"), "2th": (53, "2TH", "2 Tessalonicenses"), "53": (53, "2TH", "2 Tessalonicenses"),
    "1timothy": (54, "1TI", "1 Timóteo"), "1tim": (54, "1TI", "1 Timóteo"), "1ti": (54, "1TI", "1 Timóteo"), "54": (54, "1TI", "1 Timóteo"),
    "2timothy": (55, "2TI", "2 Timóteo"), "2tim": (55, "2TI", "2 Timóteo"), "2ti": (55, "2TI", "2 Timóteo"), "55": (55, "2TI", "2 Timóteo"),
    "titus": (56, "TIT", "Tito"), "tit": (56, "TIT", "Tito"), "56": (56, "TIT", "Tito"),
    "philemon": (57, "PHM", "Filemom"), "phlm": (57, "PHM", "Filemom"), "phm": (57, "PHM", "Filemom"), "57": (57, "PHM", "Filemom"),
    "hebrews": (58, "HEB", "Hebreus"), "heb": (58, "HEB", "Hebreus"), "58": (58, "HEB", "Hebreus"),
    "james": (59, "JAS", "Tiago"), "jas": (59, "JAS", "Tiago"), "59": (59, "JAS", "Tiago"),
    "1peter": (60, "1PE", "1 Pedro"), "1pet": (60, "1PE", "1 Pedro"), "1pe": (60, "1PE", "1 Pedro"), "60": (60, "1PE", "1 Pedro"),
    "2peter": (61, "2PE", "2 Pedro"), "2pet": (61, "2PE", "2 Pedro"), "2pe": (61, "2PE", "2 Pedro"), "61": (61, "2PE", "2 Pedro"),
    "1john": (62, "1JN", "1 João"), "1jhn": (62, "1JN", "1 João"), "1jn": (62, "1JN", "1 João"), "62": (62, "1JN", "1 João"),
    "2john": (63, "2JN", "2 João"), "2jhn": (63, "2JN", "2 João"), "2jn": (63, "2JN", "2 João"), "63": (63, "2JN", "2 João"),
    "3john": (64, "3JN", "3 João"), "3jhn": (64, "3JN", "3 João"), "3jn": (64, "3JN", "3 João"), "64": (64, "3JN", "3 João"),
    "jude": (65, "JUD", "Judas"), "jud": (65, "JUD", "Judas"), "65": (65, "JUD", "Judas"),
    "revelation": (66, "REV", "Apocalipse"), "rev": (66, "REV", "Apocalipse"), "66": (66, "REV", "Apocalipse"),
}

IGNORED_DIRS = {".git", "__pycache__", "node_modules", ".github", "docs", "schema", "schemas"}
SFL_COMP_TAGS = {"S", "P", "C", "A", "cj", "add", "s", "p", "c", "a"}

RE_BCV_DOT = re.compile(r"([1-3]?[A-Za-z]+)[.\s_]+(\d{1,3})[.:_](\d{1,3})")
RE_BCV_NUM = re.compile(r"(\d{2})(\d{3})(\d{3})")


def strip_ns(tag: str) -> str:
    if "}" in tag:
        return tag.split("}", 1)[1]
    return tag


def resolve_nt_book(raw: str):
    raw_s = str(raw or "").strip()
    # Remove prefixos numéricos de ordenação (ex.: "01-matthew", "07-1corinthians", "09-galatians")
    raw_s = re.sub(r"^\d{2}[-_\s.]+(?=[1-3]?[A-Za-z])", "", raw_s)
    clean = re.sub(r"[^a-z0-9]+", "", raw_s.lower())
    if clean in NT_BOOK_ALIASES:
        return NT_BOOK_ALIASES[clean]
    for k, val in sorted(NT_BOOK_ALIASES.items(), key=lambda kv: len(kv[0]), reverse=True):
        if len(k) >= 3 and (clean.startswith(k) or k in clean):
            return val
    return None


def parse_bcv_from_attr(val: str, default_book: int = 0) -> tuple[int, int, int]:
    s = str(val or "").strip()
    if not s:
        return (default_book, 0, 0)
    m = RE_BCV_DOT.search(s)
    if m:
        res = resolve_nt_book(m.group(1))
        bnum = res[0] if res else default_book
        return (bnum, int(m.group(2)), int(m.group(3)))
    m2 = RE_BCV_NUM.search(s)
    if m2:
        bnum = int(m2.group(1))
        if 40 <= bnum <= 66:
            return (bnum, int(m2.group(2)), int(m2.group(3)))
    parts = re.findall(r"\d+", s)
    if default_book >= 40 and len(parts) >= 2:
        return (default_book, int(parts[0]), int(parts[1]))
    return (default_book, 0, 0)


def init_sqlite_schema(conn: sqlite3.Connection) -> None:
    cur = conn.cursor()
    cur.executescript(
        """
        PRAGMA journal_mode = OFF;
        PRAGMA synchronous = OFF;
        PRAGMA temp_store = MEMORY;

        DROP TABLE IF EXISTS source_meta;
        DROP TABLE IF EXISTS opentext_books;
        DROP TABLE IF EXISTS opentext_verses;
        DROP TABLE IF EXISTS opentext_clauses;
        DROP TABLE IF EXISTS opentext_tokens;

        CREATE TABLE source_meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE opentext_books (
            book_num INTEGER PRIMARY KEY,
            code TEXT NOT NULL,
            name_orig TEXT NOT NULL,
            name_pt TEXT NOT NULL,
            chapters_count INTEGER NOT NULL DEFAULT 0,
            verses_count INTEGER NOT NULL DEFAULT 0,
            clauses_count INTEGER NOT NULL DEFAULT 0,
            tokens_count INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE opentext_verses (
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            text_greek TEXT NOT NULL,
            clauses_count INTEGER NOT NULL DEFAULT 0,
            token_count INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (book, chapter, verse)
        );

        CREATE TABLE opentext_clauses (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            clause_idx INTEGER NOT NULL,
            clause_id TEXT NOT NULL DEFAULT '',
            clause_type TEXT NOT NULL DEFAULT '',
            level TEXT NOT NULL DEFAULT '',
            text_greek TEXT NOT NULL DEFAULT '',
            components_json TEXT NOT NULL DEFAULT '[]'
        );

        CREATE TABLE opentext_tokens (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            pos_idx INTEGER NOT NULL,
            clause_id TEXT NOT NULL DEFAULT '',
            clause_func TEXT NOT NULL DEFAULT '',
            group_func TEXT NOT NULL DEFAULT '',
            surface TEXT NOT NULL,
            lemma TEXT NOT NULL DEFAULT '',
            pos TEXT NOT NULL DEFAULT '',
            morph TEXT NOT NULL DEFAULT '',
            gloss_en TEXT NOT NULL DEFAULT ''
        );
        """
    )
    conn.commit()


def create_indexes(conn: sqlite3.Connection) -> None:
    cur = conn.cursor()
    cur.executescript(
        """
        CREATE INDEX idx_ot_verses_bc ON opentext_verses (book, chapter);
        CREATE INDEX idx_ot_clauses_bcv ON opentext_clauses (book, chapter, verse);
        CREATE INDEX idx_ot_tokens_bcv ON opentext_tokens (book, chapter, verse);
        CREATE INDEX idx_ot_tokens_lemma ON opentext_tokens (lemma);
        """
    )
    conn.commit()


def extract_word_surface(el: ET.Element) -> str:
    att = el.attrib
    surf = (el.text or att.get("text") or att.get("form") or att.get("greek") or att.get("word") or "").strip()
    if not surf:
        for child in el:
            ct = strip_ns(child.tag).lower()
            if ct in ("wf", "text", "form", "greek", "word", "surface") and child.text and child.text.strip():
                surf = child.text.strip()
                break
    if not surf:
        surf = (att.get("lemma") or att.get("lex") or "").strip()
    return surf


def collect_text_words(elem: ET.Element) -> str:
    words = []
    for sub in elem.iter():
        t = strip_ns(sub.tag).lower()
        if t in ("w", "word", "wf"):
            txt = extract_word_surface(sub)
            if txt:
                words.append(txt)
    if not words:
        raw = "".join(elem.itertext()).strip()
        return re.sub(r"\s+", " ", raw)
    return " ".join(words)


def build_database(repo_dir: Path, output_db: Path, repo_url: str) -> None:
    xml_files = []
    for p in sorted(repo_dir.rglob("*.xml")):
        if any(part in IGNORED_DIRS for part in p.parts):
            continue
        xml_files.append(p)

    print(f"[OpenText] Ficheiros XML candidatos ({len(xml_files)})")

    for sample_p in xml_files[:3]:
        try:
            raw_head = sample_p.read_text(encoding="utf-8", errors="replace")[:520].replace("\n", " ")
            print(f"[OpenText] AMOSTRA {sample_p.relative_to(repo_dir)} -> {raw_head}")
        except Exception as exc:
            print(f"[OpenText] AMOSTRA erro em {sample_p.name}: {exc}")

    if output_db.exists():
        output_db.unlink()
    output_db.parent.mkdir(parents=True, exist_ok=True)

    conn = sqlite3.connect(str(output_db))
    init_sqlite_schema(conn)
    cur = conn.cursor()

    verse_tokens: dict[tuple[int, int, int], list[dict]] = {}
    verse_clauses: dict[tuple[int, int, int], list[dict]] = {}
    books_seen: dict[int, tuple[str, str, str]] = {}

    for xfile in xml_files:
        book_info = resolve_nt_book(xfile.stem) or resolve_nt_book(xfile.parent.name)
        default_book = book_info[0] if book_info else 0

        try:
            tree = ET.parse(xfile)
            root = tree.getroot()
        except Exception:
            continue

        if default_book == 0:
            root_book = resolve_nt_book(
                root.attrib.get("book") or root.attrib.get("id") or root.attrib.get("name") or ""
            )
            if root_book:
                book_info = root_book
                default_book = root_book[0]

        if default_book < 40 or default_book > 66:
            continue

        books_seen[default_book] = (book_info[1], xfile.stem, book_info[2])

        cur_ch = 1
        cur_vs = 1

        def walk(el: ET.Element, cl_id: str, cl_fn: str, grp_fn: str):
            nonlocal cur_ch, cur_vs
            tag = strip_ns(el.tag)
            tlow = tag.lower()
            att = el.attrib

            # Atualiza capítulo/versículo em marcos (<chapter>, <verse>, <milestone>)
            if tlow in ("chapter", "ch"):
                ch_raw = att.get("num") or att.get("n") or att.get("id") or att.get("ref") or ""
                m_num = re.search(r"\d+", ch_raw)
                if m_num:
                    cur_ch = int(m_num.group(0))
            elif tlow in ("verse", "v"):
                ref_raw = att.get("ref") or att.get("osisID") or att.get("id") or att.get("num") or att.get("n") or ""
                _, c2, v2 = parse_bcv_from_attr(ref_raw, default_book)
                if c2 > 0 and v2 > 0:
                    cur_ch, cur_vs = c2, v2
                elif ref_raw.isdigit():
                    cur_vs = int(ref_raw)
            elif tlow == "milestone":
                m_unit = (att.get("unit") or att.get("type") or "").lower()
                ref_raw = att.get("ref") or att.get("osisID") or att.get("id") or att.get("num") or att.get("n") or ""
                if m_unit in ("chapter", "ch"):
                    m_num = re.search(r"\d+", ref_raw)
                    if m_num:
                        cur_ch = int(m_num.group(0))
                elif m_unit in ("verse", "v"):
                    _, c2, v2 = parse_bcv_from_attr(ref_raw, default_book)
                    if c2 > 0 and v2 > 0:
                        cur_ch, cur_vs = c2, v2
                    else:
                        m_num = re.search(r"\d+", ref_raw)
                        if m_num:
                            cur_vs = int(m_num.group(0))
                else:
                    _, c2, v2 = parse_bcv_from_attr(ref_raw, default_book)
                    if c2 > 0 and v2 > 0:
                        cur_ch, cur_vs = c2, v2

            next_cl_id = cl_id
            next_cl_fn = cl_fn
            next_grp_fn = grp_fn

            is_clause = tlow in ("cl", "clause") or (tlow == "unit" and (att.get("type") or "").lower() in ("cl", "clause"))
            is_wg = tlow in ("wg", "wordgroup", "group") or (tlow == "unit" and (att.get("type") or "").lower() in ("wg", "wordgroup"))

            if is_clause:
                next_cl_id = (
                    att.get("id")
                    or att.get("old_id")
                    or att.get("ref")
                    or f"cl_{default_book}_{cur_ch}_{cur_vs}_{len(verse_clauses.get((default_book, cur_ch, cur_vs), [])) + 1}"
                )
                cl_type = att.get("connect") or att.get("subtype") or att.get("kind") or att.get("type") or "primary"
                cl_level = att.get("level") or ""

                comps = []
                for child in el:
                    ctag = strip_ns(child.tag)
                    clow = ctag.lower()
                    if (
                        ctag in SFL_COMP_TAGS
                        or clow in ("s", "p", "c", "a", "cj", "add", "component", "clausecomponent", "element")
                        or (clow == "unit" and (child.attrib.get("type") or "").lower() == "wg")
                    ):
                        fn_code = (
                            child.attrib.get("function")
                            or child.attrib.get("role")
                            or child.attrib.get("subtype")
                            or (child.attrib.get("type") if clow != "unit" else "wg")
                            or ctag
                        )
                        ctxt = collect_text_words(child)
                        if ctxt:
                            comps.append({"fn": fn_code, "txt": ctxt})

                cl_text = collect_text_words(el)
                if cl_text or comps:
                    verse_clauses.setdefault((default_book, cur_ch, cur_vs), []).append({
                        "clause_id": next_cl_id,
                        "clause_type": cl_type,
                        "level": cl_level,
                        "text_greek": cl_text,
                        "components": comps,
                    })

            elif tag in SFL_COMP_TAGS or tlow in ("component", "clausecomponent", "element"):
                next_cl_fn = att.get("function") or att.get("type") or att.get("role") or tag

            elif is_wg:
                next_grp_fn = att.get("function") or att.get("role") or att.get("subtype") or att.get("class") or "wg"

            elif tlow in ("w", "word", "wf"):
                ref_attr = att.get("ref") or att.get("id") or att.get("old_id") or ""
                _, c_tok, v_tok = parse_bcv_from_attr(ref_attr, default_book)
                if c_tok > 0 and v_tok > 0:
                    cur_ch, cur_vs = c_tok, v_tok

                surf = extract_word_surface(el)
                if surf:
                    lemma = (att.get("lemma") or att.get("lex") or "").strip()
                    pos = (att.get("pos") or att.get("class") or "").strip()
                    morph = (att.get("morph") or att.get("parse") or "").strip()
                    gloss = (att.get("gloss") or att.get("en") or "").strip()
                    verse_tokens.setdefault((default_book, cur_ch, cur_vs), []).append({
                        "clause_id": next_cl_id,
                        "clause_func": next_cl_fn,
                        "group_func": next_grp_fn,
                        "surface": surf,
                        "lemma": lemma,
                        "pos": pos,
                        "morph": morph,
                        "gloss_en": gloss,
                    })
                return

            for child in el:
                walk(child, next_cl_id, next_cl_fn, next_grp_fn)

        walk(root, "", "", "")

    # Inserir dados no SQLite
    book_chapters: dict[int, set[int]] = {}
    book_verses_cnt: dict[int, int] = {}
    book_clauses_cnt: dict[int, int] = {}
    book_tokens_cnt: dict[int, int] = {}

    verse_rows = []
    clause_rows = []
    token_rows = []

    all_bcv = sorted(set(verse_tokens.keys()) | set(verse_clauses.keys()))
    for (bnum, cnum, vnum) in all_bcv:
        toks = verse_tokens.get((bnum, cnum, vnum), [])
        cls = verse_clauses.get((bnum, cnum, vnum), [])
        if not toks and not cls:
            continue

        book_chapters.setdefault(bnum, set()).add(cnum)
        book_verses_cnt[bnum] = book_verses_cnt.get(bnum, 0) + 1
        book_clauses_cnt[bnum] = book_clauses_cnt.get(bnum, 0) + len(cls)
        book_tokens_cnt[bnum] = book_tokens_cnt.get(bnum, 0) + len(toks)

        v_text = " ".join(t["surface"] for t in toks).strip() or " ".join(c["text_greek"] for c in cls).strip()
        verse_rows.append((bnum, cnum, vnum, v_text, len(cls), len(toks)))

        for cidx, cl in enumerate(cls, start=1):
            clause_rows.append((
                bnum,
                cnum,
                vnum,
                cidx,
                cl["clause_id"],
                cl["clause_type"],
                cl["level"],
                cl["text_greek"],
                json.dumps(cl["components"], ensure_ascii=False),
            ))

        for pidx, t in enumerate(toks, start=1):
            token_rows.append((
                bnum,
                cnum,
                vnum,
                pidx,
                t["clause_id"],
                t["clause_func"],
                t["group_func"],
                t["surface"],
                t["lemma"],
                t["pos"],
                t["morph"],
                t["gloss_en"],
            ))

    cur.executemany(
        """
        INSERT INTO opentext_verses (book, chapter, verse, text_greek, clauses_count, token_count)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        verse_rows,
    )
    cur.executemany(
        """
        INSERT INTO opentext_clauses (
            book, chapter, verse, clause_idx, clause_id, clause_type, level, text_greek, components_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        clause_rows,
    )
    cur.executemany(
        """
        INSERT INTO opentext_tokens (
            book, chapter, verse, pos_idx, clause_id, clause_func, group_func,
            surface, lemma, pos, morph, gloss_en
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        token_rows,
    )

    book_rows = []
    for bnum in sorted(book_verses_cnt.keys()):
        bcode, borig, bpt = books_seen.get(bnum, (f"B{bnum}", f"Book{bnum}", f"Livro {bnum}"))
        book_rows.append((
            bnum,
            bcode,
            borig,
            bpt,
            len(book_chapters.get(bnum, set())),
            book_verses_cnt.get(bnum, 0),
            book_clauses_cnt.get(bnum, 0),
            book_tokens_cnt.get(bnum, 0),
        ))
    cur.executemany(
        """
        INSERT INTO opentext_books (
            book_num, code, name_orig, name_pt, chapters_count, verses_count, clauses_count, tokens_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        book_rows,
    )

    create_indexes(conn)

    meta_rows = [
        ("project_id", "opentext_nt"),
        ("display_name", "OpenText (SFL NT)"),
        ("author", "OpenText.org (McMaster Divinity College)"),
        ("license", "CC BY-SA 4.0 / OpenText.org"),
        ("repo_url", repo_url),
        ("edition", "OpenText.org GNT Annotation v1.0"),
        ("language", "grc"),
        ("testament", "NT"),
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
        f"[OpenText] Concluído com sucesso: {output_db} ({size_mb:.2f} MB | "
        f"Livros={len(book_rows)}, Versículos={len(verse_rows)}, Orações={len(clause_rows)}, Tokens={len(token_rows)})"
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Compila OpenText.org (SFL NT) em SQLite isolado.")
    parser.add_argument("--repo-dir", required=True, help="Caminho do clone local do repositório OpenText.org")
    parser.add_argument("--output", required=True, help="Caminho de saída do ficheiro opentext_nt.db")
    parser.add_argument("--repo-url", default="https://github.com/OpenText-org/GNT_annotation_v1.0", help="URL oficial do repositório")
    args = parser.parse_args()
    build_database(Path(args.repo_dir).resolve(), Path(args.output).resolve(), args.repo_url)


if __name__ == "__main__":
    main()

# FIM build_opentext_nt.py

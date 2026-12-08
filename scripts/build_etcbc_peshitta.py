#!/usr/bin/env python3
"""
Compilador independente do banco SQLite `etcbc_peshitta.db` (v2 — prioridade `book@en` + abreviaturas + `witness`).
Fonte única e exclusiva: ETCBC/peshitta (Vrije Universiteit Amsterdam — Text-Fabric)
Repositório oficial: https://github.com/ETCBC/peshitta
Licença da fonte: CC BY-NC 4.0 / ETCBC Open Data

Protocolo Anti-Regressão aplicado:
- Lê exclusivamente ficheiros `*.tf` reais em disco na pasta `tf/` mais recente.
- Ignora ficheiros internos `__*` (como `__structure__`) e trata `@node` / `@edge` separadamente.
- Prioriza `book@en` sobre `book` e aceita abreviaturas curtas (Gn, Ex, Lv, Nm, Dt, etc.).
- Preserva a feature `witness` (manuscrito siríaco, ex.: 7a1) em `extra_json` e `morph`.
"""

import argparse
import datetime
import json
import re
import sqlite3
from pathlib import Path

# Mapeamento dos 39 livros canónicos do AT + livros adicionais da Peshitta (>= 100)
PESHITTA_BOOKS = {
    # Pentateuco
    "genesis": (1, "Gênesis", 1), "gen": (1, "Gênesis", 1), "gn": (1, "Gênesis", 1),
    "exodus": (2, "Êxodo", 1), "exod": (2, "Êxodo", 1), "ex": (2, "Êxodo", 1),
    "leviticus": (3, "Levítico", 1), "lev": (3, "Levítico", 1), "lv": (3, "Levítico", 1),
    "numbers": (4, "Números", 1), "num": (4, "Números", 1), "nm": (4, "Números", 1),
    "deuteronomy": (5, "Deuteronômio", 1), "deut": (5, "Deuteronômio", 1), "dt": (5, "Deuteronômio", 1),
    # Históricos
    "joshua": (6, "Josué", 1), "josh": (6, "Josué", 1), "js": (6, "Josué", 1),
    "judges": (7, "Juízes", 1), "judg": (7, "Juízes", 1), "ju": (7, "Juízes", 1), "jg": (7, "Juízes", 1),
    "ruth": (8, "Rute", 1), "ru": (8, "Rute", 1), "rt": (8, "Rute", 1),
    "1_samuel": (9, "1 Samuel", 1), "1samuel": (9, "1 Samuel", 1), "samuel_i": (9, "1 Samuel", 1), "1s": (9, "1 Samuel", 1), "1sa": (9, "1 Samuel", 1),
    "2_samuel": (10, "2 Samuel", 1), "2samuel": (10, "2 Samuel", 1), "samuel_ii": (10, "2 Samuel", 1), "2s": (10, "2 Samuel", 1), "2sa": (10, "2 Samuel", 1),
    "1_kings": (11, "1 Reis", 1), "1kings": (11, "1 Reis", 1), "kings_i": (11, "1 Reis", 1), "1k": (11, "1 Reis", 1), "1ki": (11, "1 Reis", 1),
    "2_kings": (12, "2 Reis", 1), "2kings": (12, "2 Reis", 1), "kings_ii": (12, "2 Reis", 1), "2k": (12, "2 Reis", 1), "2ki": (12, "2 Reis", 1),
    "1_chronicles": (13, "1 Crônicas", 1), "1chronicles": (13, "1 Crônicas", 1), "chronicles_i": (13, "1 Crônicas", 1), "1ch": (13, "1 Crônicas", 1),
    "2_chronicles": (14, "2 Crônicas", 1), "2chronicles": (14, "2 Crônicas", 1), "chronicles_ii": (14, "2 Crônicas", 1), "2ch": (14, "2 Crônicas", 1),
    "ezra": (15, "Esdras", 1), "ezr": (15, "Esdras", 1),
    "nehemiah": (16, "Neemias", 1), "neh": (16, "Neemias", 1), "ne": (16, "Neemias", 1),
    "esther": (17, "Ester", 1), "esth": (17, "Ester", 1), "es": (17, "Ester", 1), "est": (17, "Ester", 1),
    # Poéticos
    "job": (18, "Jó", 1), "jb": (18, "Jó", 1),
    "psalms": (19, "Salmos", 1), "psalm": (19, "Salmos", 1), "ps": (19, "Salmos", 1), "psa": (19, "Salmos", 1),
    "proverbs": (20, "Provérbios", 1), "prov": (20, "Provérbios", 1), "pr": (20, "Provérbios", 1),
    "ecclesiastes": (21, "Eclesiastes", 1), "qoheleth": (21, "Eclesiastes", 1), "eccl": (21, "Eclesiastes", 1), "ec": (21, "Eclesiastes", 1), "qoh": (21, "Eclesiastes", 1),
    "song_of_songs": (22, "Cânticos", 1), "song_of_solomon": (22, "Cânticos", 1), "canticles": (22, "Cânticos", 1), "song": (22, "Cânticos", 1), "ct": (22, "Cânticos", 1), "ca": (22, "Cânticos", 1),
    # Profetas Maiores
    "isaiah": (23, "Isaías", 1), "isa": (23, "Isaías", 1), "is": (23, "Isaías", 1),
    "jeremiah": (24, "Jeremias", 1), "jer": (24, "Jeremias", 1), "jr": (24, "Jeremias", 1), "je": (24, "Jeremias", 1),
    "lamentations": (25, "Lamentações", 1), "lam": (25, "Lamentações", 1), "la": (25, "Lamentações", 1),
    "ezekiel": (26, "Ezequiel", 1), "ezek": (26, "Ezequiel", 1), "ez": (26, "Ezequiel", 1),
    "daniel": (27, "Daniel", 1), "dan": (27, "Daniel", 1), "da": (27, "Daniel", 1), "dn": (27, "Daniel", 1),
    # Profetas Menores
    "hosea": (28, "Oséias", 1), "hos": (28, "Oséias", 1), "ho": (28, "Oséias", 1),
    "joel": (29, "Joel", 1), "jl": (29, "Joel", 1), "joe": (29, "Joel", 1),
    "amos": (30, "Amós", 1), "am": (30, "Amós", 1),
    "obadiah": (31, "Obadias", 1), "obad": (31, "Obadias", 1), "ob": (31, "Obadias", 1),
    "jonah": (32, "Jonas", 1), "jon": (32, "Jonas", 1), "jn": (32, "Jonas", 1),
    "micah": (33, "Miquéias", 1), "mic": (33, "Miquéias", 1), "mi": (33, "Miquéias", 1),
    "nahum": (34, "Naum", 1), "nah": (34, "Naum", 1), "na": (34, "Naum", 1),
    "habakkuk": (35, "Habacuque", 1), "hab": (35, "Habacuque", 1), "hb": (35, "Habacuque", 1),
    "zephaniah": (36, "Sofonias", 1), "zeph": (36, "Sofonias", 1), "zp": (36, "Sofonias", 1), "zep": (36, "Sofonias", 1),
    "haggai": (37, "Ageu", 1), "hag": (37, "Ageu", 1), "hg": (37, "Ageu", 1),
    "zechariah": (38, "Zacarias", 1), "zech": (38, "Zacarias", 1), "zc": (38, "Zacarias", 1), "zec": (38, "Zacarias", 1),
    "malachi": (39, "Malaquias", 1), "mal": (39, "Malaquias", 1), "ml": (39, "Malaquias", 1),
    # Deuterocanónicos / Apócrifos presentes na Peshitta (>= 100)
    "tobit": (101, "Tobias (Peshitta)", 0), "tob": (101, "Tobias (Peshitta)", 0),
    "judith": (102, "Judite (Peshitta)", 0), "jdt": (102, "Judite (Peshitta)", 0),
    "wisdom": (103, "Sabedoria (Peshitta)", 0), "wisdom_of_solomon": (103, "Sabedoria (Peshitta)", 0), "wis": (103, "Sabedoria (Peshitta)", 0),
    "sirach": (104, "Eclesiástico / Sirácida (Peshitta)", 0), "ben_sira": (104, "Eclesiástico / Sirácida (Peshitta)", 0), "ecclesiasticus": (104, "Eclesiástico / Sirácida (Peshitta)", 0), "sir": (104, "Eclesiástico / Sirácida (Peshitta)", 0),
    "baruch": (105, "Baruque (Peshitta)", 0), "1_baruch": (105, "1 Baruque (Peshitta)", 0), "bar": (105, "Baruque (Peshitta)", 0),
    "2_baruch": (106, "2 Baruque / Apocalipse Siríaco (Peshitta)", 0),
    "epistle_of_jeremiah": (107, "Carta de Jeremias (Peshitta)", 0), "letter_of_jeremiah": (107, "Carta de Jeremias (Peshitta)", 0),
    "bel_and_the_dragon": (108, "Bel e o Dragão (Peshitta)", 0), "bel": (108, "Bel e o Dragão (Peshitta)", 0),
    "susanna": (109, "Susana (Peshitta)", 0), "sus": (109, "Susana (Peshitta)", 0),
    "1_maccabees": (110, "1 Macabeus (Peshitta)", 0), "1maccabees": (110, "1 Macabeus (Peshitta)", 0), "1ma": (110, "1 Macabeus (Peshitta)", 0),
    "2_maccabees": (111, "2 Macabeus (Peshitta)", 0), "2maccabees": (111, "2 Macabeus (Peshitta)", 0), "2ma": (111, "2 Macabeus (Peshitta)", 0),
    "3_maccabees": (112, "3 Macabeus (Peshitta)", 0), "3maccabees": (112, "3 Macabeus (Peshitta)", 0), "3ma": (112, "3 Macabeus (Peshitta)", 0),
    "4_maccabees": (113, "4 Macabeus (Peshitta)", 0), "4maccabees": (113, "4 Macabeus (Peshitta)", 0), "4ma": (113, "4 Macabeus (Peshitta)", 0),
    "4_ezra": (114, "4 Esdras (Peshitta)", 0), "2_esdras": (114, "4 Esdras (Peshitta)", 0),
    "odes": (115, "Odes (Peshitta)", 0),
    "psalms_of_solomon": (116, "Salmos de Salomão (Peshitta)", 0),
    "prayer_of_manasseh": (117, "Oração de Manassés (Peshitta)", 0),
    "apocryphal_psalms": (118, "Salmos Apócrifos 151-155 (Peshitta)", 0),
}


def normalize_book_key(raw_name: str) -> str:
    s = str(raw_name or "").strip().lower()
    s = re.sub(r"[\s\-]+", "_", s)
    s = re.sub(r"[^a-z0-9_]+", "", s)
    return s


def resolve_peshitta_book(raw_name: str, fallback_seq: int) -> tuple[int, str, int]:
    key = normalize_book_key(raw_name)
    if key in PESHITTA_BOOKS:
        return PESHITTA_BOOKS[key]
    compact = key.replace("_", "")
    if compact in PESHITTA_BOOKS:
        return PESHITTA_BOOKS[compact]
    return (150 + fallback_seq, f"{raw_name} (Peshitta)", 0)


def unescape_tf_value(val: str) -> str:
    if "\\" not in val:
        return val
    return (
        val.replace("\\n", "\n")
        .replace("\\t", "\t")
        .replace("\\\\", "\\")
    )


def find_latest_tf_dir(repo_dir: Path) -> Path:
    candidates = []
    for otype_path in repo_dir.rglob("otype.tf"):
        parent = otype_path.parent
        if (parent / "oslots.tf").exists():
            ver_parts = [int(x) for x in re.findall(r"\d+", parent.name)]
            candidates.append((ver_parts, str(parent), parent))
    if not candidates:
        raise FileNotFoundError(f"Nenhuma pasta Text-Fabric (com otype.tf e oslots.tf) encontrada em {repo_dir}")
    candidates.sort(key=lambda item: (item[0], item[1]), reverse=True)
    return candidates[0][2]


def inspect_tf_header(tf_path: Path) -> tuple[str, dict[str, str]]:
    kind = ""
    meta = {}
    with tf_path.open("r", encoding="utf-8-sig", errors="replace") as fh:
        for line in fh:
            s = line.strip()
            if not s or not s.startswith("@"):
                break
            if s in ("@node", "@edge", "@config"):
                kind = s[1:]
            elif "=" in s:
                k, v = s[1:].split("=", 1)
                meta[k.strip()] = v.strip()
    return kind, meta


def read_tf_node_feature(tf_path: Path) -> dict[int, str]:
    data = {}
    in_header = True
    cur_node = 0

    with tf_path.open("r", encoding="utf-8-sig", errors="replace") as fh:
        for raw_line in fh:
            line = raw_line.rstrip("\r\n")
            if in_header:
                if not line.strip():
                    in_header = False
                continue
            if not line:
                continue

            if "\t" in line:
                left, val = line.split("\t", 1)
                val = unescape_tf_value(val)
                left = left.strip()
                if "-" in left:
                    a_str, b_str = left.split("-", 1)
                    a_num, b_num = int(a_str), int(b_str)
                    for n in range(a_num, b_num + 1):
                        data[n] = val
                    cur_node = b_num
                else:
                    cur_node = int(left)
                    data[cur_node] = val
            else:
                cur_node += 1
                data[cur_node] = unescape_tf_value(line)

    return data


def expand_slot_spec(spec: str) -> list[int]:
    slots = []
    for part in spec.split(","):
        p = part.strip()
        if not p:
            continue
        if "-" in p:
            a_str, b_str = p.split("-", 1)
            a_num, b_num = int(a_str), int(b_str)
            slots.extend(range(a_num, b_num + 1))
        else:
            slots.append(int(p))
    return slots


def read_tf_oslots(oslots_path: Path, max_slot: int) -> dict[int, list[int]]:
    out = {}
    in_header = True
    cur_node = max_slot

    with oslots_path.open("r", encoding="utf-8-sig", errors="replace") as fh:
        for raw_line in fh:
            line = raw_line.rstrip("\r\n")
            if in_header:
                if not line.strip():
                    in_header = False
                continue
            if not line:
                continue

            if "\t" in line:
                left, right = line.split("\t", 1)
                cur_node = int(left.strip())
                out[cur_node] = expand_slot_spec(right.strip())
            else:
                cur_node += 1
                out[cur_node] = expand_slot_spec(line.strip())

    return out


def pick_first_feature(available: dict[str, Path], candidates: list[str]) -> str:
    for name in candidates:
        if name in available:
            return name
    return ""


def init_sqlite_schema(conn: sqlite3.Connection) -> None:
    cur = conn.cursor()
    cur.executescript(
        """
        PRAGMA journal_mode = OFF;
        PRAGMA synchronous = OFF;
        PRAGMA temp_store = MEMORY;

        DROP TABLE IF EXISTS source_meta;
        DROP TABLE IF EXISTS peshitta_books;
        DROP TABLE IF EXISTS peshitta_verses;
        DROP TABLE IF EXISTS peshitta_tokens;

        CREATE TABLE source_meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE peshitta_books (
            book_num INTEGER PRIMARY KEY,
            code TEXT NOT NULL,
            name_orig TEXT NOT NULL,
            name_pt TEXT NOT NULL,
            is_canonical INTEGER NOT NULL DEFAULT 1,
            chapters_count INTEGER NOT NULL DEFAULT 0,
            verses_count INTEGER NOT NULL DEFAULT 0,
            tokens_count INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE peshitta_verses (
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            text_syriac TEXT NOT NULL,
            text_etcbc TEXT NOT NULL DEFAULT '',
            token_count INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (book, chapter, verse)
        );

        CREATE TABLE peshitta_tokens (
            id INTEGER PRIMARY KEY,
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            pos_idx INTEGER NOT NULL,
            surface_syr TEXT NOT NULL,
            surface_etcbc TEXT NOT NULL DEFAULT '',
            trailer TEXT NOT NULL DEFAULT '',
            lemma TEXT NOT NULL DEFAULT '',
            root TEXT NOT NULL DEFAULT '',
            pos TEXT NOT NULL DEFAULT '',
            morph TEXT NOT NULL DEFAULT '',
            gloss_en TEXT NOT NULL DEFAULT '',
            extra_json TEXT NOT NULL DEFAULT ''
        );
        """
    )
    conn.commit()


def create_indexes(conn: sqlite3.Connection) -> None:
    cur = conn.cursor()
    cur.executescript(
        """
        CREATE INDEX idx_pesh_tok_bcv ON peshitta_tokens (book, chapter, verse, pos_idx);
        CREATE INDEX idx_pesh_tok_syr ON peshitta_tokens (surface_syr);
        CREATE INDEX idx_pesh_tok_etcbc ON peshitta_tokens (surface_etcbc);
        CREATE INDEX idx_pesh_tok_lemma ON peshitta_tokens (lemma);
        CREATE INDEX idx_pesh_v_bc ON peshitta_verses (book, chapter);
        """
    )
    conn.commit()


def build_database(repo_dir: Path, output_db: Path) -> None:
    tf_dir = find_latest_tf_dir(repo_dir)
    print(f"[ETCBC/peshitta] Pasta Text-Fabric selecionada: {tf_dir.relative_to(repo_dir)}")

    node_features: dict[str, Path] = {}
    for tf_file in sorted(tf_dir.glob("*.tf")):
        stem = tf_file.stem
        if stem.startswith("__"):
            continue
        kind, _meta = inspect_tf_header(tf_file)
        if kind == "node":
            node_features[stem] = tf_file

    print(f"[ETCBC/peshitta] Features @node detetadas ({len(node_features)}): {sorted(node_features.keys())}")

    if "otype" not in node_features:
        raise RuntimeError("Ficheiro otype.tf não encontrado ou sem cabeçalho @node.")

    otype = read_tf_node_feature(node_features["otype"])
    word_slots = [n for n, t in otype.items() if t == "word"]
    if not word_slots:
        raise RuntimeError("Nenhum nó do tipo 'word' encontrado em otype.tf.")
    max_slot = max(word_slots)

    oslots = read_tf_oslots(tf_dir / "oslots.tf", max_slot)

    # Prioriza `book@en` (nomes completos em inglês) antes de `book` (abreviaturas)
    f_book = pick_first_feature(node_features, ["book@en", "book", "book_etcbc", "book_en"])
    f_chapter = pick_first_feature(node_features, ["chapter"])
    f_verse = pick_first_feature(node_features, ["verse"])
    f_syr = pick_first_feature(node_features, ["word", "word_syr", "g_word_utf8", "word_utf8"])
    f_etcbc = pick_first_feature(node_features, ["word_etcbc", "g_word", "word_wit", "word_translit"])
    f_trailer = pick_first_feature(node_features, ["trailer", "trailer_utf8", "trailer_etcbc"])
    f_lemma = pick_first_feature(node_features, ["lex", "lex_utf8", "lex_etcbc", "lemma"])
    f_root = pick_first_feature(node_features, ["root", "root_etcbc"])
    f_pos = pick_first_feature(node_features, ["sp", "pos", "pdp"])
    f_gloss = pick_first_feature(node_features, ["gloss", "gloss_en"])
    f_witness = pick_first_feature(node_features, ["witness"])

    print(
        f"[ETCBC/peshitta] Mapeamento -> book={f_book}, chapter={f_chapter}, verse={f_verse}, "
        f"syr={f_syr}, etcbc={f_etcbc}, trailer={f_trailer}, witness={f_witness}, "
        f"lemma={f_lemma}, root={f_root}, pos={f_pos}, gloss={f_gloss}"
    )

    book_feat = read_tf_node_feature(node_features[f_book]) if f_book else {}
    chap_feat = read_tf_node_feature(node_features[f_chapter]) if f_chapter else {}
    verse_feat = read_tf_node_feature(node_features[f_verse]) if f_verse else {}
    syr_feat = read_tf_node_feature(node_features[f_syr]) if f_syr else {}
    etcbc_feat = read_tf_node_feature(node_features[f_etcbc]) if f_etcbc else {}
    trailer_feat = read_tf_node_feature(node_features[f_trailer]) if f_trailer else {}
    lemma_feat = read_tf_node_feature(node_features[f_lemma]) if f_lemma else {}
    root_feat = read_tf_node_feature(node_features[f_root]) if f_root else {}
    pos_feat = read_tf_node_feature(node_features[f_pos]) if f_pos else {}
    gloss_feat = read_tf_node_feature(node_features[f_gloss]) if f_gloss else {}
    witness_feat = read_tf_node_feature(node_features[f_witness]) if f_witness else {}

    morph_names = [n for n in ("vs", "vt", "ps", "nu", "gn", "st", "prs", "pfm", "vbs", "vbe", "nme", "uvf") if n in node_features]
    morph_feats = {name: read_tf_node_feature(node_features[name]) for name in morph_names}

    slot_book: dict[int, str] = {}
    slot_chap: dict[int, int] = {}
    slot_verse: dict[int, int] = {}
    slot_witness: dict[int, str] = {}

    for node_id, ntype in otype.items():
        if ntype == "book":
            bname = book_feat.get(node_id, "").strip()
            wit = witness_feat.get(node_id, "").strip()
            if node_id in oslots:
                for s in oslots[node_id]:
                    if bname:
                        slot_book[s] = bname
                    if wit:
                        slot_witness[s] = wit
        elif ntype == "chapter":
            c_raw = chap_feat.get(node_id, "").strip()
            wit = witness_feat.get(node_id, "").strip()
            if node_id in oslots:
                c_num = int(c_raw) if c_raw.isdigit() else 0
                for s in oslots[node_id]:
                    if c_num > 0:
                        slot_chap[s] = c_num
                    if wit and s not in slot_witness:
                        slot_witness[s] = wit
        elif ntype == "verse":
            v_raw = verse_feat.get(node_id, "").strip()
            wit = witness_feat.get(node_id, "").strip()
            if node_id in oslots:
                v_num = int(v_raw) if v_raw.isdigit() else 0
                for s in oslots[node_id]:
                    if v_num > 0:
                        slot_verse[s] = v_num
                    if wit and s not in slot_witness:
                        slot_witness[s] = wit

    if output_db.exists():
        output_db.unlink()
    output_db.parent.mkdir(parents=True, exist_ok=True)

    conn = sqlite3.connect(str(output_db))
    init_sqlite_schema(conn)
    cur = conn.cursor()

    books_info = {}
    verses_agg = {}
    unknown_book_seq = 0
    book_name_to_num = {}

    token_batch = []
    pos_counters = {}
    total_tokens = 0

    def flush_tokens():
        if token_batch:
            cur.executemany(
                """
                INSERT INTO peshitta_tokens (
                    id, book, chapter, verse, pos_idx,
                    surface_syr, surface_etcbc, trailer, lemma, root,
                    pos, morph, gloss_en, extra_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                token_batch,
            )
            token_batch.clear()

    for slot in sorted(word_slots):
        bname = slot_book.get(slot, "")
        ch = slot_chap.get(slot, 0)
        vs = slot_verse.get(slot, 0)
        if not bname or ch <= 0 or vs <= 0:
            continue

        if bname not in book_name_to_num:
            bnum, name_pt, is_can = resolve_peshitta_book(bname, unknown_book_seq)
            if bnum >= 150:
                unknown_book_seq += 1
            book_name_to_num[bname] = bnum
            if bnum not in books_info:
                books_info[bnum] = {
                    "book_num": bnum,
                    "code": normalize_book_key(bname),
                    "name_orig": bname,
                    "name_pt": name_pt,
                    "is_canonical": is_can,
                    "chapters": set(),
                    "verses": set(),
                    "tokens": 0,
                }
        else:
            bnum = book_name_to_num[bname]

        syr = syr_feat.get(slot, "").strip()
        etcbc = etcbc_feat.get(slot, "").strip()
        if not syr and etcbc:
            syr = etcbc
        if not syr:
            continue

        trailer = trailer_feat.get(slot, " ")
        lemma = lemma_feat.get(slot, "").strip()
        root = root_feat.get(slot, "").strip()
        pos = pos_feat.get(slot, "").strip()
        gloss_en = gloss_feat.get(slot, "").strip()
        wit = witness_feat.get(slot, "").strip() or slot_witness.get(slot, "")

        morph_parts = []
        extra_dict = {}
        if wit:
            extra_dict["witness"] = wit
            morph_parts.append(f"witness={wit}")
        for mname, mdict in morph_feats.items():
            mval = mdict.get(slot, "").strip()
            if mval and mval not in ("NA", "unknown", "none"):
                morph_parts.append(f"{mname}={mval}")
                extra_dict[mname] = mval
        morph_str = "; ".join(morph_parts)
        extra_json = json.dumps(extra_dict, ensure_ascii=False) if extra_dict else ""

        bcv = (bnum, ch, vs)
        pos_idx = pos_counters.get(bcv, 0) + 1
        pos_counters[bcv] = pos_idx

        binfo = books_info[bnum]
        binfo["chapters"].add(ch)
        binfo["verses"].add((ch, vs))
        binfo["tokens"] += 1

        vagg = verses_agg.get(bcv)
        if vagg is None:
            vagg = {"syr": [], "etcbc": [], "count": 0}
            verses_agg[bcv] = vagg
        vagg["syr"].append(syr)
        if etcbc:
            vagg["etcbc"].append(etcbc)
        vagg["count"] += 1

        total_tokens += 1
        token_batch.append(
            (
                slot,
                bnum,
                ch,
                vs,
                pos_idx,
                syr,
                etcbc,
                trailer,
                lemma,
                root,
                pos,
                morph_str,
                gloss_en,
                extra_json,
            )
        )
        if len(token_batch) >= 25000:
            flush_tokens()

    flush_tokens()

    if total_tokens == 0:
        conn.close()
        raise RuntimeError("Compilação falhou: 0 tokens extraídos de ETCBC/peshitta.")

    book_rows = [
        (
            b["book_num"],
            b["code"],
            b["name_orig"],
            b["name_pt"],
            b["is_canonical"],
            len(b["chapters"]),
            len(b["verses"]),
            b["tokens"],
        )
        for b in sorted(books_info.values(), key=lambda x: x["book_num"])
    ]
    cur.executemany(
        """
        INSERT INTO peshitta_books (
            book_num, code, name_orig, name_pt, is_canonical,
            chapters_count, verses_count, tokens_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        book_rows,
    )

    verse_rows = [
        (
            bcv[0],
            bcv[1],
            bcv[2],
            " ".join(vagg["syr"]).strip(),
            " ".join(vagg["etcbc"]).strip(),
            vagg["count"],
        )
        for bcv, vagg in sorted(verses_agg.items())
    ]
    cur.executemany(
        """
        INSERT INTO peshitta_verses (
            book, chapter, verse, text_syriac, text_etcbc, token_count
        ) VALUES (?, ?, ?, ?, ?, ?)
        """,
        verse_rows,
    )

    create_indexes(conn)

    meta_rows = [
        ("project_id", "etcbc_peshitta"),
        ("display_name", "Peshitta (Siríaco — ETCBC)"),
        ("author", "ETCBC (Vrije Universiteit Amsterdam — Peshitta OT Text-Fabric)"),
        ("license", "CC BY-NC 4.0 / ETCBC Open Data"),
        ("repo_url", "https://github.com/ETCBC/peshitta"),
        ("edition", f"Peshitta OT ({tf_dir.name})"),
        ("language", "syr"),
        ("testament", "OT"),
        ("schema_version", "1"),
        ("built_at", datetime.datetime.now(datetime.timezone.utc).isoformat()),
        ("books_count", str(len(book_rows))),
        ("verses_count", str(len(verse_rows))),
        ("tokens_count", str(total_tokens)),
        ("features_json", json.dumps(sorted(node_features.keys()), ensure_ascii=False)),
    ]
    cur.executemany("INSERT INTO source_meta (key, value) VALUES (?, ?)", meta_rows)
    conn.commit()
    cur.execute("VACUUM")
    conn.close()

    size_mb = output_db.stat().st_size / (1024 * 1024)
    print(
        f"[ETCBC/peshitta] Concluído com sucesso: {output_db} ({size_mb:.2f} MB | "
        f"Livros={len(book_rows)}, Versículos={len(verse_rows)}, Tokens={total_tokens})"
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Compila ETCBC/peshitta (Text-Fabric) em SQLite isolado.")
    parser.add_argument("--repo-dir", required=True, help="Caminho do clone local de ETCBC/peshitta")
    parser.add_argument("--output", required=True, help="Caminho de saída do ficheiro etcbc_peshitta.db")
    args = parser.parse_args()
    build_database(Path(args.repo_dir).resolve(), Path(args.output).resolve())


if __name__ == "__main__":
    main()

# FIM build_etcbc_peshitta.py

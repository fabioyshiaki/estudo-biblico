#!/usr/bin/env python3
"""
Compilador independente do banco SQLite `centerblc_lxx.db` (v2 — filtro estrito de features @node).
Fonte única e exclusiva: CenterBLC/LXX (Septuaginta de Rahlfs 1935 em formato Text-Fabric)
Repositório oficial: https://github.com/CenterBLC/LXX
Licença da fonte: CC BY-NC 4.0 (DOI: 10.5281/zenodo.5826308)

Regras de arquitetura:
- NÃO mistura dados de outros autores ou projetos.
- Carrega exclusivamente arquivos `.tf` de nós (`@node`) reais do disco, evitando
  features computadas internas (`__structure__`, etc.) que falham quando `structureTypes`
  não é definido em `otext.tf`.
- Mapeia os 39 livros protocanônicos do AT para 1..39 (compatível com o app) e livros
  deuterocanônicos para 101+ (sem colidir com o NT 40..66).
- Preserva recensões paralelas de Rahlfs (ex.: JudgA/JudgB, JoshA/JoshB, DanOG/DanTh, TobBA/TobS)
  na coluna `recension`.
"""

import argparse
import datetime
import json
import re
import sqlite3
import sys
from pathlib import Path

try:
    from tf.fabric import Fabric
except ImportError as exc:
    sys.stderr.write(
        "ERRO: pacote 'text-fabric' não instalado. Execute: pip install text-fabric\n"
    )
    raise SystemExit(1) from exc


# Mapeamento abrangente de códigos/nomes de livros da Septuaginta (Rahlfs / CenterBLC)
# Formato: chave normalizada -> (book_num, canonical_code, name_pt, is_canonical, default_recension)
LXX_BOOK_MAP = {
    # 39 livros protocanônicos do AT (1..39)
    "gen": (1, "Gen", "Gênesis", 1, ""),
    "genesis": (1, "Gen", "Gênesis", 1, ""),
    "exod": (2, "Exod", "Êxodo", 1, ""),
    "exodus": (2, "Exod", "Êxodo", 1, ""),
    "exo": (2, "Exod", "Êxodo", 1, ""),
    "lev": (3, "Lev", "Levítico", 1, ""),
    "leviticus": (3, "Lev", "Levítico", 1, ""),
    "num": (4, "Num", "Números", 1, ""),
    "numbers": (4, "Num", "Números", 1, ""),
    "deut": (5, "Deut", "Deuteronômio", 1, ""),
    "deuteronomy": (5, "Deut", "Deuteronômio", 1, ""),
    "deu": (5, "Deut", "Deuteronômio", 1, ""),
    "josh": (6, "Josh", "Josué", 1, ""),
    "joshua": (6, "Josh", "Josué", 1, ""),
    "jos": (6, "Josh", "Josué", 1, ""),
    "josha": (6, "JoshA", "Josué (Códice A)", 1, "A"),
    "joshb": (6, "JoshB", "Josué (Códice B)", 1, "B"),
    "judg": (7, "Judg", "Juízes", 1, ""),
    "judges": (7, "Judg", "Juízes", 1, ""),
    "jdg": (7, "Judg", "Juízes", 1, ""),
    "judga": (7, "JudgA", "Juízes (Códice A)", 1, "A"),
    "judgb": (7, "JudgB", "Juízes (Códice B)", 1, "B"),
    "ruth": (8, "Ruth", "Rute", 1, ""),
    "rut": (8, "Ruth", "Rute", 1, ""),
    "1sam": (9, "1Sam", "1 Samuel", 1, ""),
    "1samuel": (9, "1Sam", "1 Samuel", 1, ""),
    "1kgdms": (9, "1Sam", "1 Samuel (1 Reinos)", 1, ""),
    "1regn": (9, "1Sam", "1 Samuel (1 Reinos)", 1, ""),
    "1bas": (9, "1Sam", "1 Samuel (1 Reinos)", 1, ""),
    "2sam": (10, "2Sam", "2 Samuel", 1, ""),
    "2samuel": (10, "2Sam", "2 Samuel", 1, ""),
    "2kgdms": (10, "2Sam", "2 Samuel (2 Reinos)", 1, ""),
    "2regn": (10, "2Sam", "2 Samuel (2 Reinos)", 1, ""),
    "2bas": (10, "2Sam", "2 Samuel (2 Reinos)", 1, ""),
    "1kgs": (11, "1Kgs", "1 Reis", 1, ""),
    "1kings": (11, "1Kgs", "1 Reis", 1, ""),
    "3kgdms": (11, "1Kgs", "1 Reis (3 Reinos)", 1, ""),
    "3regn": (11, "1Kgs", "1 Reis (3 Reinos)", 1, ""),
    "3bas": (11, "1Kgs", "1 Reis (3 Reinos)", 1, ""),
    "2kgs": (12, "2Kgs", "2 Reis", 1, ""),
    "2kings": (12, "2Kgs", "2 Reis", 1, ""),
    "4kgdms": (12, "2Kgs", "2 Reis (4 Reinos)", 1, ""),
    "4regn": (12, "2Kgs", "2 Reis (4 Reinos)", 1, ""),
    "4bas": (12, "2Kgs", "2 Reis (4 Reinos)", 1, ""),
    "1chr": (13, "1Chr", "1 Crônicas", 1, ""),
    "1chron": (13, "1Chr", "1 Crônicas", 1, ""),
    "1chronicles": (13, "1Chr", "1 Crônicas", 1, ""),
    "1par": (13, "1Chr", "1 Crônicas", 1, ""),
    "2chr": (14, "2Chr", "2 Crônicas", 1, ""),
    "2chron": (14, "2Chr", "2 Crônicas", 1, ""),
    "2chronicles": (14, "2Chr", "2 Crônicas", 1, ""),
    "2par": (14, "2Chr", "2 Crônicas", 1, ""),
    "ezra": (15, "Ezra", "Esdras", 1, ""),
    "ezr": (15, "Ezra", "Esdras", 1, ""),
    "2esdr": (15, "2Esdr", "Esdras-Neemias (2 Esdras LXX)", 1, ""),
    "esdrb": (15, "2Esdr", "Esdras-Neemias (2 Esdras LXX)", 1, ""),
    "neh": (16, "Neh", "Neemias", 1, ""),
    "nehemiah": (16, "Neh", "Neemias", 1, ""),
    "esth": (17, "Esth", "Ester", 1, ""),
    "esther": (17, "Esth", "Ester", 1, ""),
    "est": (17, "Esth", "Ester", 1, ""),
    "job": (18, "Job", "Jó", 1, ""),
    "ps": (19, "Ps", "Salmos (numeração LXX)", 1, ""),
    "pss": (19, "Ps", "Salmos (numeração LXX)", 1, ""),
    "psa": (19, "Ps", "Salmos (numeração LXX)", 1, ""),
    "psalms": (19, "Ps", "Salmos (numeração LXX)", 1, ""),
    "prov": (20, "Prov", "Provérbios", 1, ""),
    "proverbs": (20, "Prov", "Provérbios", 1, ""),
    "pro": (20, "Prov", "Provérbios", 1, ""),
    "eccl": (21, "Eccl", "Eclesiastes", 1, ""),
    "ecclesiastes": (21, "Eccl", "Eclesiastes", 1, ""),
    "qoh": (21, "Eccl", "Eclesiastes", 1, ""),
    "ecc": (21, "Eccl", "Eclesiastes", 1, ""),
    "song": (22, "Song", "Cantares", 1, ""),
    "cant": (22, "Song", "Cantares", 1, ""),
    "sng": (22, "Song", "Cantares", 1, ""),
    "songofsongs": (22, "Song", "Cantares", 1, ""),
    "isa": (23, "Isa", "Isaías", 1, ""),
    "isaiah": (23, "Isa", "Isaías", 1, ""),
    "jer": (24, "Jer", "Jeremias", 1, ""),
    "jeremiah": (24, "Jer", "Jeremias", 1, ""),
    "lam": (25, "Lam", "Lamentações", 1, ""),
    "lamentations": (25, "Lam", "Lamentações", 1, ""),
    "ezek": (26, "Ezek", "Ezequiel", 1, ""),
    "ezekiel": (26, "Ezek", "Ezequiel", 1, ""),
    "ezk": (26, "Ezek", "Ezequiel", 1, ""),
    "dan": (27, "Dan", "Daniel", 1, ""),
    "daniel": (27, "Dan", "Daniel", 1, ""),
    "danog": (27, "DanOG", "Daniel (Grego Antigo / OG)", 1, "OG"),
    "danth": (27, "DanTh", "Daniel (Teodocião)", 1, "Th"),
    "hos": (28, "Hos", "Oséias", 1, ""),
    "hosea": (28, "Hos", "Oséias", 1, ""),
    "joel": (29, "Joel", "Joel", 1, ""),
    "jol": (29, "Joel", "Joel", 1, ""),
    "amos": (30, "Amos", "Amós", 1, ""),
    "amo": (30, "Amos", "Amós", 1, ""),
    "obad": (31, "Obad", "Obadias", 1, ""),
    "obadiah": (31, "Obad", "Obadias", 1, ""),
    "oba": (31, "Obad", "Obadias", 1, ""),
    "jonah": (32, "Jonah", "Jonas", 1, ""),
    "jon": (32, "Jonah", "Jonas", 1, ""),
    "mic": (33, "Mic", "Miqueias", 1, ""),
    "micah": (33, "Mic", "Miqueias", 1, ""),
    "nah": (34, "Nah", "Naum", 1, ""),
    "nahum": (34, "Nah", "Naum", 1, ""),
    "nam": (34, "Nah", "Naum", 1, ""),
    "hab": (35, "Hab", "Habacuque", 1, ""),
    "habakkuk": (35, "Hab", "Habacuque", 1, ""),
    "zeph": (36, "Zeph", "Sofonias", 1, ""),
    "zephaniah": (36, "Zeph", "Sofonias", 1, ""),
    "zep": (36, "Zeph", "Sofonias", 1, ""),
    "hag": (37, "Hag", "Ageu", 1, ""),
    "haggai": (37, "Hag", "Ageu", 1, ""),
    "zech": (38, "Zech", "Zacarias", 1, ""),
    "zechariah": (38, "Zech", "Zacarias", 1, ""),
    "zec": (38, "Zech", "Zacarias", 1, ""),
    "mal": (39, "Mal", "Malaquias", 1, ""),
    "malachi": (39, "Mal", "Malaquias", 1, ""),
    # Livros deuterocanônicos / escritos adicionais da Septuaginta de Rahlfs (101+)
    "1esdr": (101, "1Esdr", "1 Esdras (LXX)", 0, ""),
    "esdra": (101, "1Esdr", "1 Esdras (LXX)", 0, ""),
    "tob": (102, "Tob", "Tobias", 0, ""),
    "tobit": (102, "Tob", "Tobias", 0, ""),
    "tobba": (102, "TobBA", "Tobias (Códices B/A)", 0, "BA"),
    "tobs": (102, "TobS", "Tobias (Códice Sinaítico)", 0, "S"),
    "jdt": (103, "Jdt", "Judite", 0, ""),
    "judith": (103, "Jdt", "Judite", 0, ""),
    "1macc": (104, "1Macc", "1 Macabeus", 0, ""),
    "1mac": (104, "1Macc", "1 Macabeus", 0, ""),
    "2macc": (105, "2Macc", "2 Macabeus", 0, ""),
    "2mac": (105, "2Macc", "2 Macabeus", 0, ""),
    "3macc": (106, "3Macc", "3 Macabeus", 0, ""),
    "3mac": (106, "3Macc", "3 Macabeus", 0, ""),
    "4macc": (107, "4Macc", "4 Macabeus", 0, ""),
    "4mac": (107, "4Macc", "4 Macabeus", 0, ""),
    "wis": (108, "Wis", "Sabedoria de Salomão", 0, ""),
    "wisdom": (108, "Wis", "Sabedoria de Salomão", 0, ""),
    "sir": (109, "Sir", "Eclesiástico (Sirácida)", 0, ""),
    "sirach": (109, "Sir", "Eclesiástico (Sirácida)", 0, ""),
    "psssol": (110, "PssSol", "Salmos de Salomão", 0, ""),
    "pssol": (110, "PssSol", "Salmos de Salomão", 0, ""),
    "odes": (111, "Odes", "Odes (LXX)", 0, ""),
    "bar": (112, "Bar", "Baruque", 0, ""),
    "baruch": (112, "Bar", "Baruque", 0, ""),
    "epjer": (113, "EpJer", "Carta de Jeremias", 0, ""),
    "letjer": (113, "EpJer", "Carta de Jeremias", 0, ""),
    "sus": (114, "Sus", "Susana", 0, ""),
    "susog": (114, "SusOG", "Susana (OG)", 0, "OG"),
    "susth": (114, "SusTh", "Susana (Teodocião)", 0, "Th"),
    "bel": (115, "Bel", "Bel e o Dragão", 0, ""),
    "belog": (115, "BelOG", "Bel e o Dragão (OG)", 0, "OG"),
    "belth": (115, "BelTh", "Bel e o Dragão (Teodocião)", 0, "Th"),
    "prman": (116, "PrMan", "Oração de Manassés", 0, ""),
    "prazar": (117, "PrAzar", "Oração de Azarias", 0, ""),
}

FEATURE_CANDIDATES = {
    "surface": ["word", "g_word_utf8", "text", "unicode", "g_word", "surface", "utf8"],
    "word_plain": ["g_cons_utf8", "word_plain", "norm", "normalized", "abc_order", "bol_dict_abc"],
    "lemma": ["lex_utf8", "lex", "lemma", "voc_lex_utf8", "bol_lexeme_dict", "lexeme"],
    "translit": ["translit", "trans", "g_word_trans", "lex_trans", "beta_plain", "beta"],
    "pos": ["sp", "cls", "pos", "part_of_speech"],
    "morph": ["morph", "morphology", "m_code", "morph_code", "subpos"],
    "gram_case": ["case", "ca"],
    "gender": ["gender", "gn"],
    "number": ["number", "nu"],
    "tense": ["tense", "vt"],
    "voice": ["voice", "vs"],
    "mood": ["mood", "vm"],
    "person": ["person", "ps"],
    "degree": ["degree", "dg"],
    "gloss_en": ["gloss", "gloss_en", "english", "g_gloss", "bol_gloss"],
    "strong": ["strong", "strongs", "strong_num"],
    "freq_lex": ["freq_lex", "freq", "lex_freq", "freq_occ"],
    "book": ["book", "bk"],
    "chapter": ["chapter", "ch"],
    "verse": ["verse", "vs_num", "v"],
    "trailer": ["trailer", "trailer_utf8", "after", "punc"],
}


def norm_book_key(raw: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", str(raw or "").strip().lower())


def parse_int_safe(val, default=0) -> int:
    if val is None:
        return default
    if isinstance(val, int):
        return val
    m = re.search(r"\d+", str(val))
    return int(m.group(0)) if m else default


def find_tf_data_dir(repo_dir: Path) -> tuple[Path, str]:
    """Localiza o subdiretório Text-Fabric mais recente contendo `otype.tf`."""
    candidates = []
    for otype_file in repo_dir.rglob("otype.tf"):
        parent = otype_file.parent
        if any(part.startswith(".") for part in parent.parts):
            continue
        candidates.append(parent)

    if not candidates:
        raise FileNotFoundError(f"Nenhum arquivo 'otype.tf' encontrado em {repo_dir}")

    candidates.sort(
        key=lambda p: (
            1 if "tf" in [part.lower() for part in p.parts] else 0,
            str(p),
        ),
        reverse=True,
    )
    chosen = candidates[0]
    return chosen, chosen.name


def collect_disk_node_features(tf_dir: Path, tf_instance: Fabric) -> list[str]:
    """
    Lê os arquivos `*.tf` reais do disco e retorna apenas features `@node` carregáveis,
    excluindo warp (`otype`, `oslots`, `otext`), edges (`@edge`), configs (`@config`)
    e features internas computadas (`__*`, como `__structure__`).
    """
    skip_names = {"otype", "oslots", "otext"}
    node_features = []

    for tf_file in sorted(tf_dir.glob("*.tf")):
        stem = tf_file.stem
        if stem in skip_names or stem.startswith("__"):
            continue
        if stem not in tf_instance.features:
            continue

        meta = tf_instance.features[stem]
        if getattr(meta, "isEdge", False) or getattr(meta, "isConfig", False):
            continue

        # Confirma pelo cabeçalho real do arquivo .tf que é uma feature de nó (@node)
        first_header = ""
        try:
            with tf_file.open("r", encoding="utf-8", errors="ignore") as fh:
                for _ in range(10):
                    line = fh.readline()
                    if not line:
                        break
                    stripped = line.strip().lower()
                    if stripped:
                        first_header = stripped
                        break
        except OSError:
            continue

        if first_header.startswith("@node"):
            node_features.append(stem)

    return sorted(node_features)


def load_tf_api_safely(tf_dir: Path, tf_instance: Fabric, node_features: list[str]):
    """
    Carrega todas as features `@node` de uma vez; se alguma feature isolada falhar,
    faz fallback carregando warp + cada feature individualmente para não abortar o build.
    """
    api = tf_instance.load(" ".join(node_features), silent="deep")
    if api:
        return api, node_features

    print("[CenterBLC/LXX] Aviso: carga em lote falhou; ativando carga individual segura...")
    api = tf_instance.load("", silent="deep")
    if not api:
        raise RuntimeError(f"Falha ao carregar núcleo Text-Fabric (warp/otext) em {tf_dir}")

    loaded = []
    skipped = []
    for feat in node_features:
        ok = tf_instance.load(feat, add=True, silent="deep")
        if ok:
            loaded.append(feat)
        else:
            skipped.append(feat)

    if skipped:
        print(f"[CenterBLC/LXX] Features ignoradas por falha individual: {skipped}")
    return tf_instance.api, loaded


def resolve_feature_map(available_features: set[str]) -> dict[str, str]:
    """Mapeia cada campo lógico para o primeiro nome de feature presente no dataset."""
    resolved = {}
    low_lookup = {f.lower(): f for f in available_features}
    for logical_name, cand_list in FEATURE_CANDIDATES.items():
        for cand in cand_list:
            if cand in available_features:
                resolved[logical_name] = cand
                break
            if cand.lower() in low_lookup:
                resolved[logical_name] = low_lookup[cand.lower()]
                break
    return resolved


def init_sqlite_schema(conn: sqlite3.Connection) -> None:
    cur = conn.cursor()
    cur.executescript(
        """
        PRAGMA journal_mode = OFF;
        PRAGMA synchronous = OFF;
        PRAGMA temp_store = MEMORY;

        DROP TABLE IF EXISTS source_meta;
        DROP TABLE IF EXISTS lxx_books;
        DROP TABLE IF EXISTS lxx_verses;
        DROP TABLE IF EXISTS lxx_tokens;

        CREATE TABLE source_meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE lxx_books (
            book_num INTEGER NOT NULL,
            recension TEXT NOT NULL DEFAULT '',
            code TEXT NOT NULL,
            name_orig TEXT NOT NULL,
            name_pt TEXT NOT NULL,
            is_canonical INTEGER NOT NULL DEFAULT 1,
            chapters_count INTEGER NOT NULL DEFAULT 0,
            verses_count INTEGER NOT NULL DEFAULT 0,
            tokens_count INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (book_num, recension)
        );

        CREATE TABLE lxx_verses (
            book INTEGER NOT NULL,
            recension TEXT NOT NULL DEFAULT '',
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            book_code TEXT NOT NULL,
            text_greek TEXT NOT NULL,
            token_count INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (book, recension, chapter, verse)
        );

        CREATE TABLE lxx_tokens (
            id INTEGER PRIMARY KEY,
            book INTEGER NOT NULL,
            recension TEXT NOT NULL DEFAULT '',
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            pos_idx INTEGER NOT NULL,
            book_code TEXT NOT NULL,
            surface TEXT NOT NULL,
            word_plain TEXT NOT NULL DEFAULT '',
            lemma TEXT NOT NULL DEFAULT '',
            translit TEXT NOT NULL DEFAULT '',
            pos TEXT NOT NULL DEFAULT '',
            morph TEXT NOT NULL DEFAULT '',
            gram_case TEXT NOT NULL DEFAULT '',
            gender TEXT NOT NULL DEFAULT '',
            number TEXT NOT NULL DEFAULT '',
            tense TEXT NOT NULL DEFAULT '',
            voice TEXT NOT NULL DEFAULT '',
            mood TEXT NOT NULL DEFAULT '',
            person TEXT NOT NULL DEFAULT '',
            degree TEXT NOT NULL DEFAULT '',
            gloss_en TEXT NOT NULL DEFAULT '',
            strong TEXT NOT NULL DEFAULT '',
            freq_lex INTEGER NOT NULL DEFAULT 0
        );
        """
    )
    conn.commit()


def create_indexes(conn: sqlite3.Connection) -> None:
    cur = conn.cursor()
    cur.executescript(
        """
        CREATE INDEX idx_lxx_tok_bcv ON lxx_tokens (book, recension, chapter, verse, pos_idx);
        CREATE INDEX idx_lxx_tok_lemma ON lxx_tokens (lemma);
        CREATE INDEX idx_lxx_tok_strong ON lxx_tokens (strong);
        CREATE INDEX idx_lxx_verses_bc ON lxx_verses (book, recension, chapter);
        """
    )
    conn.commit()


def resolve_book_metadata(raw_book_name: str, unknown_counter: dict) -> tuple[int, str, str, int, str]:
    raw_clean = str(raw_book_name or "").strip()
    key = norm_book_key(raw_clean)
    if key in LXX_BOOK_MAP:
        return LXX_BOOK_MAP[key]

    m = re.match(r"^([a-z0-9]+?)(og|th|ba|a|b|s)$", key)
    if m and m.group(1) in LXX_BOOK_MAP:
        bnum, code, name_pt, is_can, _ = LXX_BOOK_MAP[m.group(1)]
        rec = m.group(2).upper()
        return (bnum, f"{code}{rec}", f"{name_pt} ({rec})", is_can, rec)

    if key not in unknown_counter["map"]:
        next_num = 150 + len(unknown_counter["map"])
        unknown_counter["map"][key] = (
            next_num,
            raw_clean or f"Book{next_num}",
            raw_clean or f"Livro {next_num}",
            0,
            "",
        )
    return unknown_counter["map"][key]


def build_database(repo_dir: Path, output_db: Path) -> None:
    tf_dir, tf_version = find_tf_data_dir(repo_dir)
    print(f"[CenterBLC/LXX] Pasta Text-Fabric detectada: {tf_dir} (versão: {tf_version})")

    tf_instance = Fabric(locations=str(tf_dir), silent="deep")
    disk_node_features = collect_disk_node_features(tf_dir, tf_instance)
    print(f"[CenterBLC/LXX] Features @node encontradas em disco ({len(disk_node_features)}): {disk_node_features}")

    api, loaded_features = load_tf_api_safely(tf_dir, tf_instance, disk_node_features)
    F = api.F
    L = api.L
    T = api.T

    available = set(loaded_features)
    fmap = resolve_feature_map(available)
    print(f"[CenterBLC/LXX] Mapeamento lógico aplicado: {json.dumps(fmap, ensure_ascii=False)}")

    def get_feat(logical_key: str, node: int, default=""):
        fname = fmap.get(logical_key)
        if not fname:
            return default
        fobj = getattr(F, fname, None)
        if fobj is None:
            return default
        val = fobj.v(node)
        return default if val is None else val

    otypes = set(F.otype.all)
    print(f"[CenterBLC/LXX] Tipos de nós (otypes): {sorted(otypes)}")

    word_otype = "word" if "word" in otypes else next((t for t in ("w", "token", "slot") if t in otypes), "")
    verse_otype = "verse" if "verse" in otypes else ""
    chapter_otype = "chapter" if "chapter" in otypes else ""
    book_otype = "book" if "book" in otypes else ""

    if not word_otype:
        raise RuntimeError(f"Não foi possível localizar nós de palavra entre otypes={otypes}")

    if output_db.exists():
        output_db.unlink()
    output_db.parent.mkdir(parents=True, exist_ok=True)

    conn = sqlite3.connect(str(output_db))
    init_sqlite_schema(conn)
    cur = conn.cursor()

    unknown_counter = {"map": {}}
    books_stats = {}
    tokens_batch = []
    verses_batch = []
    token_seq = 0
    verse_seq = 0

    def register_book_stat(bnum, rec, code, orig_name, name_pt, is_can, ch_num, tok_cnt):
        bkey = (bnum, rec)
        st = books_stats.get(bkey)
        if not st:
            st = {
                "book_num": bnum,
                "recension": rec,
                "code": code,
                "name_orig": orig_name,
                "name_pt": name_pt,
                "is_canonical": is_can,
                "chapters": set(),
                "verses_count": 0,
                "tokens_count": 0,
            }
            books_stats[bkey] = st
        if ch_num > 0:
            st["chapters"].add(ch_num)
        st["verses_count"] += 1
        st["tokens_count"] += tok_cnt

    def flush_batches():
        if tokens_batch:
            cur.executemany(
                """
                INSERT INTO lxx_tokens (
                    id, book, recension, chapter, verse, pos_idx, book_code,
                    surface, word_plain, lemma, translit, pos, morph,
                    gram_case, gender, number, tense, voice, mood, person, degree,
                    gloss_en, strong, freq_lex
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                tokens_batch,
            )
            tokens_batch.clear()
        if verses_batch:
            cur.executemany(
                """
                INSERT OR REPLACE INTO lxx_verses (
                    book, recension, chapter, verse, book_code, text_greek, token_count
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                verses_batch,
            )
            verses_batch.clear()

    def process_verse_words(raw_book, ch_num, v_num, word_nodes):
        nonlocal token_seq, verse_seq
        if not word_nodes:
            return
        bnum, code, name_pt, is_can, rec = resolve_book_metadata(raw_book, unknown_counter)
        c_int = parse_int_safe(ch_num, 1)
        v_int = parse_int_safe(v_num, 1)

        verse_pieces = []
        pos_idx = 0
        for w in word_nodes:
            pos_idx += 1
            token_seq += 1
            surf = str(get_feat("surface", w, "") or "").strip()
            if not surf:
                surf = str(T.text(w) or "").strip()
            trailer = str(get_feat("trailer", w, "") or "")
            if surf:
                verse_pieces.append(f"{surf}{trailer}" if trailer else f"{surf} ")

            word_plain = str(get_feat("word_plain", w, "") or "").strip()
            lemma = str(get_feat("lemma", w, "") or "").strip()
            translit = str(get_feat("translit", w, "") or "").strip()
            pos = str(get_feat("pos", w, "") or "").strip()
            morph = str(get_feat("morph", w, "") or "").strip()
            gram_case = str(get_feat("gram_case", w, "") or "").strip()
            gender = str(get_feat("gender", w, "") or "").strip()
            number = str(get_feat("number", w, "") or "").strip()
            tense = str(get_feat("tense", w, "") or "").strip()
            voice = str(get_feat("voice", w, "") or "").strip()
            mood = str(get_feat("mood", w, "") or "").strip()
            person = str(get_feat("person", w, "") or "").strip()
            degree = str(get_feat("degree", w, "") or "").strip()
            gloss_en = str(get_feat("gloss_en", w, "") or "").strip()
            strong_raw = str(get_feat("strong", w, "") or "").strip()
            if strong_raw and strong_raw.isdigit():
                strong_raw = f"G{strong_raw}"
            freq_lex = parse_int_safe(get_feat("freq_lex", w, 0), 0)

            tokens_batch.append(
                (
                    token_seq,
                    bnum,
                    rec,
                    c_int,
                    v_int,
                    pos_idx,
                    code,
                    surf,
                    word_plain,
                    lemma,
                    translit,
                    pos,
                    morph,
                    gram_case,
                    gender,
                    number,
                    tense,
                    voice,
                    mood,
                    person,
                    degree,
                    gloss_en,
                    strong_raw,
                    freq_lex,
                )
            )

        verse_text = re.sub(r"\s+", " ", "".join(verse_pieces)).strip()
        verses_batch.append((bnum, rec, c_int, v_int, code, verse_text, pos_idx))
        verse_seq += 1
        register_book_stat(bnum, rec, code, str(raw_book), name_pt, is_can, c_int, pos_idx)

        if len(tokens_batch) >= 20000:
            flush_batches()

    if verse_otype:
        for v_node in F.otype.s(verse_otype):
            sec = T.sectionFromNode(v_node)
            if sec and len(sec) >= 3:
                raw_book, ch_num, v_num = sec[0], sec[1], sec[2]
            else:
                b_up = L.u(v_node, otype=book_otype) if book_otype else ()
                c_up = L.u(v_node, otype=chapter_otype) if chapter_otype else ()
                raw_book = get_feat("book", b_up[0], "") if b_up else get_feat("book", v_node, "")
                ch_num = get_feat("chapter", c_up[0], 1) if c_up else get_feat("chapter", v_node, 1)
                v_num = get_feat("verse", v_node, 1)
            w_nodes = L.d(v_node, otype=word_otype)
            process_verse_words(raw_book, ch_num, v_num, w_nodes)
    else:
        grouped = {}
        order = []
        for w_node in F.otype.s(word_otype):
            sec = T.sectionFromNode(w_node)
            if not sec or len(sec) < 3:
                continue
            key = (str(sec[0]), parse_int_safe(sec[1], 1), parse_int_safe(sec[2], 1))
            if key not in grouped:
                grouped[key] = []
                order.append(key)
            grouped[key].append(w_node)
        for key in order:
            process_verse_words(key[0], key[1], key[2], grouped[key])

    flush_batches()

    for st in sorted(books_stats.values(), key=lambda x: (x["book_num"], x["recension"])):
        cur.execute(
            """
            INSERT INTO lxx_books (
                book_num, recension, code, name_orig, name_pt,
                is_canonical, chapters_count, verses_count, tokens_count
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                st["book_num"],
                st["recension"],
                st["code"],
                st["name_orig"],
                st["name_pt"],
                st["is_canonical"],
                len(st["chapters"]),
                st["verses_count"],
                st["tokens_count"],
            ),
        )

    if token_seq == 0:
        conn.close()
        raise RuntimeError("Compilação falhou: 0 tokens extraídos de CenterBLC/LXX.")

    create_indexes(conn)

    meta_rows = [
        ("project_id", "centerblc_lxx"),
        ("display_name", "Septuaginta (LXX — Rahlfs 1935)"),
        ("author", "CenterBLC (Oliver Glanz, Adrian Negrea — Center for Biblical Linguistics and Translation)"),
        ("license", "CC BY-NC 4.0 (DOI: 10.5281/zenodo.5826308)"),
        ("repo_url", "https://github.com/CenterBLC/LXX"),
        ("edition", "Rahlfs Septuagint 1935 (Text-Fabric)"),
        ("language", "grc"),
        ("testament", "OT"),
        ("schema_version", "1"),
        ("tf_version", tf_version),
        ("built_at", datetime.datetime.now(datetime.timezone.utc).isoformat()),
        ("books_count", str(len(books_stats))),
        ("verses_count", str(verse_seq)),
        ("tokens_count", str(token_seq)),
        ("features_mapped_json", json.dumps(fmap, ensure_ascii=False)),
        ("features_available_json", json.dumps(sorted(available), ensure_ascii=False)),
    ]
    cur.executemany("INSERT INTO source_meta (key, value) VALUES (?, ?)", meta_rows)
    conn.commit()
    cur.execute("VACUUM")
    conn.close()

    size_mb = output_db.stat().st_size / (1024 * 1024)
    print(
        f"[CenterBLC/LXX] Concluído com sucesso: {output_db} "
        f"({size_mb:.2f} MB | {len(books_stats)} livros/recensões | {verse_seq} versículos | {token_seq} tokens)"
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Compila CenterBLC/LXX (Text-Fabric) em SQLite.")
    parser.add_argument("--repo-dir", required=True, help="Caminho do clone local de CenterBLC/LXX")
    parser.add_argument("--output", required=True, help="Caminho de saída do arquivo centerblc_lxx.db")
    args = parser.parse_args()
    build_database(Path(args.repo_dir).resolve(), Path(args.output).resolve())


if __name__ == "__main__":
    main()

# FIM build_centerblc_lxx.py

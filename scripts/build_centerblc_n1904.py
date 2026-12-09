#!/usr/bin/env python3
"""
Compilador independente do banco SQLite `centerblc_n1904.db` (v2 — Sinopse de Kurt Aland por perícope individual).
Fonte única e exclusiva: CenterBLC / ETCBC — Nestle 1904 GNT Text-Fabric 1.0.0 + BOLcomplement.
Licença da fonte: MIT License (Copyright (c) 2024 Center of Biblical Languages and Computing).

Correções v2:
- Agrupa `n1904_synop_events` por perícope individual (`AlandSynopEventNr`), com detecção automática
  de reinício por capítulo (`AlandSynopChapterNr`), preservando `AlandSynopNo` em `synop_section_no`.
- Constrói intervalos contíguos reais em `passages_json` usando a ordem efetiva de versículos do N1904
  (sem fundir passagens distantes do mesmo Evangelho e sem quebrar em versículos críticos omitidos).

Isolamento por autor:
- Grava exclusivamente `centerblc_n1904.db` com `project_id = centerblc_n1904` em `source_meta`.
- Preserva linhas vazias em `iter_tf_data_lines()` garantindo alinhamento exato de todos os 137.779 slots.
"""

import argparse
import datetime
import json
import re
import sqlite3
from pathlib import Path

NT_BOOK_META = {
    40: ("MAT", "Matthew", "Mateus"),
    41: ("MRK", "Mark", "Marcos"),
    42: ("LUK", "Luke", "Lucas"),
    43: ("JHN", "John", "João"),
    44: ("ACT", "Acts", "Atos"),
    45: ("ROM", "Romans", "Romanos"),
    46: ("1CO", "1_Corinthians", "1 Coríntios"),
    47: ("2CO", "2_Corinthians", "2 Coríntios"),
    48: ("GAL", "Galatians", "Gálatas"),
    49: ("EPH", "Ephesians", "Efésios"),
    50: ("PHP", "Philippians", "Filipenses"),
    51: ("COL", "Colossians", "Colossenses"),
    52: ("1TH", "1_Thessalonians", "1 Tessalonicenses"),
    53: ("2TH", "2_Thessalonians", "2 Tessalonicenses"),
    54: ("1TI", "1_Timothy", "1 Timóteo"),
    55: ("2TI", "2_Timothy", "2 Timóteo"),
    56: ("TIT", "Titus", "Tito"),
    57: ("PHM", "Philemon", "Filemom"),
    58: ("HEB", "Hebrews", "Hebreus"),
    59: ("JAS", "James", "Tiago"),
    60: ("1PE", "1_Peter", "1 Pedro"),
    61: ("2PE", "2_Peter", "2 Pedro"),
    62: ("1JN", "1_John", "1 João"),
    63: ("2JN", "2_John", "2 João"),
    64: ("3JN", "3_John", "3 João"),
    65: ("JUD", "Jude", "Judas"),
    66: ("REV", "Revelation", "Apocalipse"),
}

NT_BOOK_ALIASES = {}
for _bnum, (_code, _en, _pt) in NT_BOOK_META.items():
    NT_BOOK_ALIASES[_code.lower()] = _bnum
    NT_BOOK_ALIASES[re.sub(r"[^a-z0-9]+", "", _en.lower())] = _bnum
NT_BOOK_ALIASES.update({
    "matt": 40, "mt": 40,
    "mar": 41, "mk": 41,
    "luk": 42, "lk": 42,
    "joh": 43, "jn": 43,
    "ac": 44, "act": 44,
    "ro": 45, "rom": 45,
    "1cor": 46, "icor": 46, "icorinthians": 46,
    "2cor": 47, "iicor": 47, "iicorinthians": 47,
    "ga": 48, "gal": 48,
    "eph": 49,
    "phil": 50, "php": 50,
    "col": 51,
    "1thess": 52, "1thes": 52, "ithessalonians": 52,
    "2thess": 53, "2thes": 53, "iithessalonians": 53,
    "1tim": 54, "itimothy": 54,
    "2tim": 55, "iitimothy": 55,
    "tit": 56,
    "phlm": 57, "phm": 57, "philem": 57,
    "heb": 58,
    "jas": 59, "jam": 59,
    "1pet": 60, "ipeter": 60,
    "2pet": 61, "iipeter": 61,
    "1john": 62, "1jn": 62, "ijohn": 62,
    "2john": 63, "2jn": 63, "iijohn": 63,
    "3john": 64, "3jn": 64, "iiijohn": 64,
    "jud": 65, "jude": 65,
    "rev": 66, "re": 66,
})


def clean_ws(val: object) -> str:
    return re.sub(r"\s+", " ", str(val if val is not None else "")).strip()


def clean_opt(val: object) -> str:
    s = clean_ws(val)
    if s.lower() in ("", "none", "null", "na", "n/a", "nan"):
        return ""
    return s


def to_int(val: object, default: int = 0) -> int:
    s = clean_ws(val)
    if not s:
        return default
    try:
        return int(float(s))
    except Exception:
        m = re.search(r"-?\d+", s)
        return int(m.group(0)) if m else default


def resolve_nt_book(raw: object) -> int:
    s = clean_ws(raw)
    if not s:
        return 0
    if s.isdigit():
        n = int(s)
        if 40 <= n <= 66:
            return n
        if 1 <= n <= 27:
            return n + 39
        return 0
    key = re.sub(r"[^a-z0-9]+", "", s.lower())
    return NT_BOOK_ALIASES.get(key, 0)


def format_strong_greek(raw: object) -> str:
    s = clean_ws(raw)
    if not s:
        return ""
    m = re.search(r"(\d+)", s)
    if not m:
        return s
    num = int(m.group(1))
    return f"G{num:04d}" if num > 0 else ""


def parse_slot_spec(spec: str) -> list[tuple[int, int]]:
    ranges = []
    for part in spec.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            a_s, b_s = part.split("-", 1)
            if a_s.isdigit() and b_s.isdigit():
                ranges.append((int(a_s), int(b_s)))
        elif part.isdigit():
            n = int(part)
            ranges.append((n, n))
    return ranges


def expand_slot_ranges(ranges: list[tuple[int, int]]) -> list[int]:
    out = []
    for a, b in ranges:
        out.extend(range(a, b + 1))
    return out


def iter_tf_data_lines(path: Path):
    """
    Itera (node_start, node_end, value) de um arquivo Text-Fabric (.tf) @node em Python puro.
    Preserva linhas vazias no corpo (incrementando `cur`) para alinhamento 100% exato.
    """
    if not path.exists():
        return
    in_data = False
    cur = 0
    with path.open("r", encoding="utf-8", errors="ignore") as fh:
        for raw in fh:
            line = raw.rstrip("\r\n")
            if not in_data:
                if line == "":
                    in_data = True
                continue
            if "\t" in line:
                left, val = line.split("\t", 1)
                if "-" in left:
                    a_s, b_s = left.split("-", 1)
                    if a_s.isdigit() and b_s.isdigit():
                        a, b = int(a_s), int(b_s)
                        cur = b
                        yield (a, b, val)
                        continue
                elif left.isdigit():
                    n = int(left)
                    cur = n
                    yield (n, n, val)
                    continue
            cur += 1
            yield (cur, cur, line)


def load_tf_node_dict(
    path: Path,
    max_node: int | None = None,
    min_node: int = 1,
    skip_empty: bool = True,
) -> dict[int, str]:
    out: dict[int, str] = {}
    if not path.exists():
        return out
    for a, b, val in iter_tf_data_lines(path):
        if b < min_node:
            continue
        if max_node is not None and a > max_node:
            continue
        if skip_empty and val == "":
            continue
        lo = max(a, min_node)
        hi = min(b, max_node) if max_node is not None else b
        for n in range(lo, hi + 1):
            out[n] = val
    return out


def load_tf_edge_map(path: Path, has_values: bool = False, max_from: int | None = None) -> dict[int, list[tuple[int, str]]]:
    """Carrega um arquivo Text-Fabric @edge (com ou sem @edgeValues)."""
    out: dict[int, list[tuple[int, str]]] = {}
    if not path.exists():
        return out
    in_data = False
    cur = 0
    with path.open("r", encoding="utf-8", errors="ignore") as fh:
        for raw in fh:
            line = raw.rstrip("\r\n")
            if not in_data:
                if line == "":
                    in_data = True
                continue
            if not line:
                cur += 1
                continue
            parts = line.split("\t")
            if has_values:
                if len(parts) >= 3:
                    f_ranges = parse_slot_spec(parts[0])
                    if not f_ranges:
                        continue
                    cur = f_ranges[-1][1]
                    t_spec = parts[1]
                    val = parts[2]
                elif len(parts) == 2:
                    cur += 1
                    f_ranges = [(cur, cur)]
                    t_spec = parts[0]
                    val = parts[1]
                else:
                    continue
            else:
                if len(parts) >= 2:
                    f_ranges = parse_slot_spec(parts[0])
                    if not f_ranges:
                        continue
                    cur = f_ranges[-1][1]
                    t_spec = parts[1]
                    val = ""
                else:
                    cur += 1
                    f_ranges = [(cur, cur)]
                    t_spec = parts[0]
                    val = ""

            t_nodes = expand_slot_ranges(parse_slot_spec(t_spec))
            if not t_nodes:
                continue
            for fa, fb in f_ranges:
                if max_from is not None and fa > max_from:
                    continue
                hi = min(fb, max_from) if max_from is not None else fb
                for fn in range(fa, hi + 1):
                    lst = out.setdefault(fn, [])
                    for tn in t_nodes:
                        lst.append((tn, val))
    return out


def first_non_empty_feat(feat_map: dict[int, str], verse_node: int, slots: list[int]) -> str:
    if verse_node > 0:
        val = clean_opt(feat_map.get(verse_node, ""))
        if val:
            return val
    for s in slots:
        val = clean_opt(feat_map.get(s, ""))
        if val:
            return val
    return ""


def init_sqlite_schema(conn: sqlite3.Connection) -> None:
    cur = conn.cursor()
    cur.executescript(
        """
        PRAGMA journal_mode = OFF;
        PRAGMA synchronous = OFF;
        PRAGMA temp_store = MEMORY;

        DROP TABLE IF EXISTS source_meta;
        DROP TABLE IF EXISTS n1904_books;
        DROP TABLE IF EXISTS n1904_verses;
        DROP TABLE IF EXISTS n1904_tokens;
        DROP TABLE IF EXISTS n1904_clauses;
        DROP TABLE IF EXISTS n1904_synop_events;

        CREATE TABLE source_meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE n1904_books (
            book_num INTEGER PRIMARY KEY,
            code TEXT NOT NULL,
            name_en TEXT NOT NULL,
            name_pt TEXT NOT NULL,
            chapters_count INTEGER NOT NULL DEFAULT 0,
            verses_count INTEGER NOT NULL DEFAULT 0,
            words_count INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE n1904_verses (
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            text_greek TEXT NOT NULL DEFAULT '',
            words_count INTEGER NOT NULL DEFAULT 0,
            clauses_count INTEGER NOT NULL DEFAULT 0,
            phrases_count INTEGER NOT NULL DEFAULT 0,
            synop_no TEXT NOT NULL DEFAULT '',
            synop_chapter TEXT NOT NULL DEFAULT '',
            synop_event TEXT NOT NULL DEFAULT '',
            has_critical_sign INTEGER NOT NULL DEFAULT 0,
            has_variant INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (book, chapter, verse)
        );

        CREATE TABLE n1904_tokens (
            node INTEGER PRIMARY KEY,
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            word_pos INTEGER NOT NULL,
            surface TEXT NOT NULL DEFAULT '',
            before_txt TEXT NOT NULL DEFAULT '',
            after_txt TEXT NOT NULL DEFAULT '',
            unaccent TEXT NOT NULL DEFAULT '',
            lemma TEXT NOT NULL DEFAULT '',
            lemma_dict TEXT NOT NULL DEFAULT '',
            translit TEXT NOT NULL DEFAULT '',
            strong TEXT NOT NULL DEFAULT '',
            ln TEXT NOT NULL DEFAULT '',
            domain TEXT NOT NULL DEFAULT '',
            sp TEXT NOT NULL DEFAULT '',
            cls TEXT NOT NULL DEFAULT '',
            morph TEXT NOT NULL DEFAULT '',
            case_val TEXT NOT NULL DEFAULT '',
            number_val TEXT NOT NULL DEFAULT '',
            gender_val TEXT NOT NULL DEFAULT '',
            person_val TEXT NOT NULL DEFAULT '',
            tense_val TEXT NOT NULL DEFAULT '',
            voice_val TEXT NOT NULL DEFAULT '',
            mood_val TEXT NOT NULL DEFAULT '',
            degree_val TEXT NOT NULL DEFAULT '',
            role TEXT NOT NULL DEFAULT '',
            func TEXT NOT NULL DEFAULT '',
            gloss_pt TEXT NOT NULL DEFAULT '',
            gloss_en TEXT NOT NULL DEFAULT '',
            trans_en TEXT NOT NULL DEFAULT '',
            critical_sign TEXT NOT NULL DEFAULT '',
            variant_flag TEXT NOT NULL DEFAULT '',
            discontinuous INTEGER NOT NULL DEFAULT 0,
            freq_rank INTEGER NOT NULL DEFAULT 0,
            lemma_occ INTEGER NOT NULL DEFAULT 0,
            declension TEXT NOT NULL DEFAULT '',
            verb_type TEXT NOT NULL DEFAULT '',
            referent_str TEXT NOT NULL DEFAULT '',
            subjref_str TEXT NOT NULL DEFAULT '',
            frame_str TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE n1904_clauses (
            clause_node INTEGER PRIMARY KEY,
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            clause_idx INTEGER NOT NULL,
            clause_type TEXT NOT NULL DEFAULT '',
            cltype TEXT NOT NULL DEFAULT '',
            crule TEXT NOT NULL DEFAULT '',
            rule TEXT NOT NULL DEFAULT '',
            typ TEXT NOT NULL DEFAULT '',
            junction TEXT NOT NULL DEFAULT '',
            articular INTEGER NOT NULL DEFAULT 0,
            text_greek TEXT NOT NULL DEFAULT '',
            phrases_json TEXT NOT NULL DEFAULT '[]'
        );

        CREATE TABLE n1904_synop_events (
            synop_no TEXT PRIMARY KEY,
            synop_section_no TEXT NOT NULL DEFAULT '',
            synop_chapter_nr TEXT NOT NULL DEFAULT '',
            synop_chapter TEXT NOT NULL DEFAULT '',
            synop_event_nr TEXT NOT NULL DEFAULT '',
            synop_event TEXT NOT NULL DEFAULT '',
            passages_json TEXT NOT NULL DEFAULT '[]'
        );
        """
    )
    conn.commit()


def create_indexes(conn: sqlite3.Connection) -> None:
    cur = conn.cursor()
    cur.executescript(
        """
        CREATE INDEX idx_n1904_verses_bc ON n1904_verses (book, chapter);
        CREATE INDEX idx_n1904_verses_synop ON n1904_verses (synop_no);
        CREATE INDEX idx_n1904_tok_bcv ON n1904_tokens (book, chapter, verse);
        CREATE INDEX idx_n1904_tok_lemma ON n1904_tokens (lemma);
        CREATE INDEX idx_n1904_tok_strong ON n1904_tokens (strong);
        CREATE INDEX idx_n1904_tok_ln ON n1904_tokens (ln);
        CREATE INDEX idx_n1904_tok_unacc ON n1904_tokens (unaccent);
        CREATE INDEX idx_n1904_cl_bcv ON n1904_clauses (book, chapter, verse);
        """
    )
    conn.commit()


def build_database(repo_dir: Path, output_db: Path, repo_url: str) -> None:
    tf_dir = repo_dir / "tf" / "1.0.0"
    bol_dir = repo_dir / "BOLcomplement" / "tf" / "1.0.0"

    if not (tf_dir / "otype.tf").exists():
        raise FileNotFoundError(f"Pasta tf/1.0.0 não encontrada em {tf_dir}")

    # 1. Ler intervalos de otype.tf
    type_ranges: dict[str, tuple[int, int]] = {}
    for a, b, otype in iter_tf_data_lines(tf_dir / "otype.tf"):
        if otype:
            type_ranges[otype] = (a, b)

    if "word" not in type_ranges:
        raise RuntimeError("Tipo 'word' não encontrado em otype.tf")

    max_slot = type_ranges["word"][1]
    cl_lo, cl_hi = type_ranges.get("clause", (0, 0))
    ph_lo, ph_hi = type_ranges.get("phrase", (0, 0))
    v_lo, v_hi = type_ranges.get("verse", (0, 0))

    print(
        f"[CenterBLC-N1904] otype carregado -> words=1..{max_slot}, "
        f"clauses={cl_lo}..{cl_hi}, phrases={ph_lo}..{ph_hi}, verses={v_lo}..{v_hi}"
    )

    # 2. Carregar features de palavra (1..max_slot) do núcleo tf/1.0.0
    print("[CenterBLC-N1904] Carregando atributos de palavra (tf/1.0.0)...")
    f_bookshort = load_tf_node_dict(tf_dir / "bookshort.tf", max_node=max_slot)
    f_book = load_tf_node_dict(tf_dir / "book.tf", max_node=max_slot)
    f_chapter = load_tf_node_dict(tf_dir / "chapter.tf", max_node=max_slot)
    f_verse = load_tf_node_dict(tf_dir / "verse.tf", max_node=max_slot)

    f_text = load_tf_node_dict(tf_dir / "text.tf", max_node=max_slot, skip_empty=False)
    f_before = load_tf_node_dict(tf_dir / "before.tf", max_node=max_slot)
    f_after = load_tf_node_dict(tf_dir / "after.tf", max_node=max_slot, skip_empty=False)
    f_unaccent = load_tf_node_dict(tf_dir / "unaccent.tf", max_node=max_slot)
    f_lemma = load_tf_node_dict(tf_dir / "lemma.tf", max_node=max_slot)
    f_translit = load_tf_node_dict(tf_dir / "translit.tf", max_node=max_slot)
    f_strong = load_tf_node_dict(tf_dir / "strong.tf", max_node=max_slot)
    f_ln = load_tf_node_dict(tf_dir / "ln.tf", max_node=max_slot)
    f_domain = load_tf_node_dict(tf_dir / "domain.tf", max_node=max_slot)
    f_sp = load_tf_node_dict(tf_dir / "sp.tf", max_node=max_slot)
    f_cls = load_tf_node_dict(tf_dir / "cls.tf", max_node=max_slot)
    f_morph = load_tf_node_dict(tf_dir / "morph.tf", max_node=max_slot)
    f_case = load_tf_node_dict(tf_dir / "case.tf", max_node=max_slot)
    f_number = load_tf_node_dict(tf_dir / "number.tf", max_node=max_slot)
    f_gender = load_tf_node_dict(tf_dir / "gender.tf", max_node=max_slot)
    f_person = load_tf_node_dict(tf_dir / "person.tf", max_node=max_slot)
    f_tense = load_tf_node_dict(tf_dir / "tense.tf", max_node=max_slot)
    f_voice = load_tf_node_dict(tf_dir / "voice.tf", max_node=max_slot)
    f_mood = load_tf_node_dict(tf_dir / "mood.tf", max_node=max_slot)
    f_degree = load_tf_node_dict(tf_dir / "degree.tf", max_node=max_slot)
    f_role_w = load_tf_node_dict(tf_dir / "role.tf", max_node=max_slot)
    f_func_w = load_tf_node_dict(tf_dir / "function.tf", max_node=max_slot)
    f_gloss_en = load_tf_node_dict(tf_dir / "gloss.tf", max_node=max_slot)
    f_trans_en = load_tf_node_dict(tf_dir / "trans.tf", max_node=max_slot)
    f_crit = load_tf_node_dict(tf_dir / "criticalsign.tf", max_node=max_slot)
    f_var = load_tf_node_dict(tf_dir / "variant.tf", max_node=max_slot)
    f_disc = load_tf_node_dict(tf_dir / "discontinuous.tf", max_node=max_slot)
    f_xml_id = load_tf_node_dict(tf_dir / "id.tf", max_node=max_slot)
    f_referent = load_tf_node_dict(tf_dir / "referent.tf", max_node=max_slot)

    f_subjref = load_tf_edge_map(tf_dir / "subjref.tf", has_values=False, max_from=max_slot)
    f_frame = load_tf_edge_map(tf_dir / "frame.tf", has_values=True, max_from=max_slot)

    # 3. Carregar complementos pedagógicos + Português + Sinopse de Kurt Aland (BOLcomplement/tf/1.0.0)
    f_gloss_pt: dict[int, str] = {}
    f_bol_gloss_en: dict[int, str] = {}
    f_lemma_dict: dict[int, str] = {}
    f_freq_rank: dict[int, str] = {}
    f_lemma_occ: dict[int, str] = {}
    f_declension: dict[int, str] = {}
    f_verb_type: dict[int, str] = {}
    f_synop_no: dict[int, str] = {}
    f_synop_ch_nr: dict[int, str] = {}
    f_synop_ch: dict[int, str] = {}
    f_synop_ev_nr: dict[int, str] = {}
    f_synop_ev: dict[int, str] = {}

    if bol_dir.exists():
        print(f"[CenterBLC-N1904] Carregando BOLcomplement (glosas PT, Aland Synopsis, frequência) de {bol_dir}...")
        f_gloss_pt = load_tf_node_dict(bol_dir / "bol_gloss_PT.tf", max_node=max_slot)
        f_bol_gloss_en = load_tf_node_dict(bol_dir / "bol_gloss_EN.tf", max_node=max_slot)
        f_lemma_dict = load_tf_node_dict(bol_dir / "lemma_dict.tf", max_node=max_slot)
        f_freq_rank = load_tf_node_dict(bol_dir / "bol_frequency_rank.tf", max_node=max_slot)
        f_lemma_occ = load_tf_node_dict(bol_dir / "bol_lemma_occ.tf", max_node=max_slot)
        f_declension = load_tf_node_dict(bol_dir / "bol_noun_declension.tf", max_node=max_slot)
        f_verb_type = load_tf_node_dict(bol_dir / "bol_verb_type.tf", max_node=max_slot)
        f_synop_no = load_tf_node_dict(bol_dir / "AlandSynopNo.tf")
        f_synop_ch_nr = load_tf_node_dict(bol_dir / "AlandSynopChapterNr.tf")
        f_synop_ch = load_tf_node_dict(bol_dir / "AlandSynopChapter.tf")
        f_synop_ev_nr = load_tf_node_dict(bol_dir / "AlandSynopEventNr.tf")
        f_synop_ev = load_tf_node_dict(bol_dir / "AlandSynopEvent.tf")
        print(
            f"[CenterBLC-N1904] BOLcomplement -> gloss_PT={len(f_gloss_pt)}, "
            f"AlandSynopNo={len(f_synop_no)}, AlandSynopEventNr={len(f_synop_ev_nr)}, "
            f"freq_rank={len(f_freq_rank)}"
        )

    # Mapa rápido xml_id -> slot para resolver referent.tf em texto legível
    xml_id_to_slot: dict[str, int] = {}
    for s, xid in f_xml_id.items():
        if xid:
            xml_id_to_slot[xid] = s

    # Mapear coordenadas BCV por slot
    slot_book = [0] * (max_slot + 1)
    slot_chap = [0] * (max_slot + 1)
    slot_verse = [0] * (max_slot + 1)
    verse_slots: dict[tuple[int, int, int], list[int]] = {}

    for s in range(1, max_slot + 1):
        b = resolve_nt_book(f_bookshort.get(s, "") or f_book.get(s, ""))
        c = to_int(f_chapter.get(s, ""))
        v = to_int(f_verse.get(s, ""))
        slot_book[s] = b
        slot_chap[s] = c
        slot_verse[s] = v
        if 40 <= b <= 66 and c >= 1 and v >= 1:
            verse_slots.setdefault((b, c, v), []).append(s)

    # Índice sequencial real de versículos dentro de cada livro (para intervalos contíguos da Sinopse)
    sorted_bcvs = sorted(verse_slots.keys())
    bcv_seq_in_book: dict[tuple[int, int, int], int] = {}
    per_book_counter: dict[int, int] = {}
    for bcv in sorted_bcvs:
        bk = bcv[0]
        idx = per_book_counter.get(bk, 0) + 1
        per_book_counter[bk] = idx
        bcv_seq_in_book[bcv] = idx

    def format_node_label(target_slot: int) -> str:
        if target_slot <= 0 or target_slot > max_slot:
            return ""
        surf = clean_ws(f_text.get(target_slot, ""))
        tb = slot_book[target_slot]
        tc = slot_chap[target_slot]
        tv = slot_verse[target_slot]
        bpt = NT_BOOK_META.get(tb, ("", "", f"L{tb}"))[2]
        return f"{surf} ({bpt} {tc}:{tv})" if surf else f"{bpt} {tc}:{tv}"

    def reconstruct_text(slots: list[int]) -> str:
        parts = []
        for s in slots:
            bef = f_before.get(s, "")
            txt = f_text.get(s, "")
            aft = f_after.get(s, " ")
            parts.append(bef + txt + aft)
        return clean_ws("".join(parts))

    # 4. Carregar oslots.tf para cláusulas, sintagmas e versículos
    print("[CenterBLC-N1904] Carregando oslots.tf e sintaxe (clauses & phrases)...")
    clause_slots: dict[int, list[int]] = {}
    phrase_slots: dict[int, list[int]] = {}
    verse_node_by_bcv: dict[tuple[int, int, int], int] = {}

    for a, b, spec in iter_tf_data_lines(tf_dir / "oslots.tf"):
        if not spec:
            continue
        for n in range(a, b + 1):
            if cl_lo <= n <= cl_hi:
                clause_slots[n] = expand_slot_ranges(parse_slot_spec(spec))
            elif ph_lo <= n <= ph_hi:
                phrase_slots[n] = expand_slot_ranges(parse_slot_spec(spec))
            elif v_lo <= n <= v_hi:
                ranges = parse_slot_spec(spec)
                if ranges:
                    fs = ranges[0][0]
                    if 1 <= fs <= max_slot and slot_book[fs] >= 40:
                        verse_node_by_bcv[(slot_book[fs], slot_chap[fs], slot_verse[fs])] = n

    # Atributos de clauses e phrases
    cl_clausetype = load_tf_node_dict(tf_dir / "clausetype.tf", min_node=cl_lo, max_node=cl_hi)
    cl_cltype = load_tf_node_dict(tf_dir / "cltype.tf", min_node=cl_lo, max_node=cl_hi)
    cl_crule = load_tf_node_dict(tf_dir / "crule.tf", min_node=cl_lo, max_node=cl_hi)
    cl_rule = load_tf_node_dict(tf_dir / "rule.tf", min_node=cl_lo, max_node=cl_hi)
    cl_typ = load_tf_node_dict(tf_dir / "typ.tf", min_node=cl_lo, max_node=cl_hi)
    cl_junc = load_tf_node_dict(tf_dir / "junction.tf", min_node=cl_lo, max_node=cl_hi)
    cl_art = load_tf_node_dict(tf_dir / "articular.tf", min_node=cl_lo, max_node=cl_hi)

    ph_func = load_tf_node_dict(tf_dir / "function.tf", min_node=ph_lo, max_node=ph_hi)
    ph_role = load_tf_node_dict(tf_dir / "role.tf", min_node=ph_lo, max_node=ph_hi)
    ph_typ = load_tf_node_dict(tf_dir / "typ.tf", min_node=ph_lo, max_node=ph_hi)
    ph_rule = load_tf_node_dict(tf_dir / "rule.tf", min_node=ph_lo, max_node=ph_hi)
    ph_art = load_tf_node_dict(tf_dir / "articular.tf", min_node=ph_lo, max_node=ph_hi)

    # Mapear cada phrase à oração (clause) mais interna que contém os seus slots
    slot_to_clauses: list[list[int]] = [[] for _ in range(max_slot + 1)]
    for cl_n, slots in clause_slots.items():
        for s in slots:
            if 1 <= s <= max_slot:
                slot_to_clauses[s].append(cl_n)

    clause_phrases: dict[int, list[dict]] = {}
    verse_phrase_counts: dict[tuple[int, int, int], int] = {}

    for ph_n, p_slots in phrase_slots.items():
        if not p_slots:
            continue
        fs = p_slots[0]
        ls = p_slots[-1]
        if fs < 1 or fs > max_slot:
            continue
        bcv = (slot_book[fs], slot_chap[fs], slot_verse[fs])
        if bcv[0] >= 40:
            verse_phrase_counts[bcv] = verse_phrase_counts.get(bcv, 0) + 1

        cands = slot_to_clauses[fs]
        best_cl = 0
        best_len = 10**9
        for cl_n in cands:
            c_slots = clause_slots.get(cl_n, ())
            if len(c_slots) < best_len and (ls == fs or ls in c_slots):
                best_len = len(c_slots)
                best_cl = cl_n
        if best_cl > 0:
            clause_phrases.setdefault(best_cl, []).append({
                "node": ph_n,
                "firstSlot": fs,
                "fn": clean_opt(ph_func.get(ph_n, "")),
                "role": clean_opt(ph_role.get(ph_n, "")),
                "typ": clean_opt(ph_typ.get(ph_n, "")),
                "rule": clean_opt(ph_rule.get(ph_n, "")),
                "art": 1 if clean_ws(ph_art.get(ph_n, "")) == "1" else 0,
                "txt": reconstruct_text(p_slots),
            })

    # 5. Montar linhas de `n1904_clauses`
    clause_rows = []
    verse_clause_counts: dict[tuple[int, int, int], int] = {}

    sorted_clauses = sorted(
        ((slots[0], cl_n, slots) for cl_n, slots in clause_slots.items() if slots and 1 <= slots[0] <= max_slot),
        key=lambda x: (x[0], x[1]),
    )
    for first_slot, cl_n, c_slots in sorted_clauses:
        b = slot_book[first_slot]
        c = slot_chap[first_slot]
        v = slot_verse[first_slot]
        if b < 40 or c < 1 or v < 1:
            continue
        bcv = (b, c, v)
        c_idx = verse_clause_counts.get(bcv, 0) + 1
        verse_clause_counts[bcv] = c_idx

        ph_list = clause_phrases.get(cl_n, [])
        ph_list.sort(key=lambda x: (x["firstSlot"], x["node"]))
        compact_ph = [
            {
                "fn": p["fn"],
                "role": p["role"],
                "typ": p["typ"],
                "rule": p["rule"],
                "art": p["art"],
                "txt": p["txt"],
            }
            for p in ph_list
        ]

        clause_rows.append((
            cl_n, b, c, v, c_idx,
            clean_opt(cl_clausetype.get(cl_n, "")),
            clean_opt(cl_cltype.get(cl_n, "")),
            clean_opt(cl_crule.get(cl_n, "")),
            clean_opt(cl_rule.get(cl_n, "")),
            clean_opt(cl_typ.get(cl_n, "")),
            clean_opt(cl_junc.get(cl_n, "")),
            1 if clean_ws(cl_art.get(cl_n, "")) == "1" else 0,
            reconstruct_text(c_slots),
            json.dumps(compact_ph, ensure_ascii=False),
        ))

    # 6A. Pré-analisar a numeração da Sinopse de Kurt Aland por versículo
    verse_synop_raw: dict[tuple[int, int, int], dict] = {}
    ev_nr_to_chapters: dict[str, set[str]] = {}

    for bcv in sorted_bcvs:
        slots = verse_slots[bcv]
        v_node = verse_node_by_bcv.get(bcv, 0)
        s_sec = first_non_empty_feat(f_synop_no, v_node, slots)
        s_ch_nr = first_non_empty_feat(f_synop_ch_nr, v_node, slots)
        s_ch = first_non_empty_feat(f_synop_ch, v_node, slots)
        s_ev_nr = first_non_empty_feat(f_synop_ev_nr, v_node, slots)
        s_ev = first_non_empty_feat(f_synop_ev, v_node, slots)
        if s_ev_nr or s_sec or s_ev:
            verse_synop_raw[bcv] = {
                "sec": s_sec,
                "ch_nr": s_ch_nr,
                "ch": s_ch,
                "ev_nr": s_ev_nr,
                "ev": s_ev,
            }
            ch_id = s_ch_nr or s_sec
            if s_ev_nr and ch_id:
                ev_nr_to_chapters.setdefault(s_ev_nr, set()).add(ch_id)

    ev_nr_resets_per_chapter = any(len(chs) > 1 for chs in ev_nr_to_chapters.values())
    print(
        f"[CenterBLC-N1904] Sinopse Aland -> versículos_anotados={len(verse_synop_raw)}, "
        f"ev_nr_distintos={len(ev_nr_to_chapters)}, reinicia_por_capitulo={ev_nr_resets_per_chapter}"
    )

    def resolve_synop_key(sinfo: dict | None) -> str:
        if not sinfo:
            return ""
        ev_nr = sinfo["ev_nr"]
        ch_id = sinfo["ch_nr"] or sinfo["sec"]
        if ev_nr:
            if ev_nr_resets_per_chapter and ch_id:
                return f"{ch_id}.{ev_nr}"
            return ev_nr
        if sinfo["sec"] and sinfo["ev"]:
            return f"{sinfo['sec']}:{sinfo['ev']}"
        return sinfo["sec"] or ch_id

    # 6B. Montar `n1904_tokens`, `n1904_verses`, `n1904_synop_events` e `n1904_books`
    token_rows = []
    verse_rows = []
    synop_events_map: dict[str, dict] = {}
    book_chaps: dict[int, set[int]] = {}
    book_verses_cnt: dict[int, int] = {}
    book_words_cnt: dict[int, int] = {}
    pt_gloss_filled = 0

    for bcv in sorted_bcvs:
        b, c, v = bcv
        slots = verse_slots[bcv]
        sinfo = verse_synop_raw.get(bcv)
        syn_key = resolve_synop_key(sinfo)
        syn_ch = sinfo["ch"] if sinfo else ""
        syn_ev = sinfo["ev"] if sinfo else ""

        if syn_key and sinfo:
            ev_obj = synop_events_map.get(syn_key)
            if ev_obj is None:
                ev_obj = {
                    "synop_no": syn_key,
                    "synop_section_no": sinfo["sec"],
                    "synop_chapter_nr": sinfo["ch_nr"],
                    "synop_chapter": sinfo["ch"],
                    "synop_event_nr": sinfo["ev_nr"],
                    "synop_event": sinfo["ev"],
                    "books": {},
                }
                synop_events_map[syn_key] = ev_obj
            ev_obj["books"].setdefault(b, []).append((c, v))

        has_crit = 0
        has_var = 0

        for pos_idx, s in enumerate(slots, start=1):
            crit_s = clean_opt(f_crit.get(s, ""))
            var_s = clean_opt(f_var.get(s, ""))
            if crit_s:
                has_crit = 1
            if var_s:
                has_var = 1

            g_pt = clean_opt(f_gloss_pt.get(s, ""))
            if g_pt:
                pt_gloss_filled += 1
            g_en = clean_opt(f_gloss_en.get(s, "")) or clean_opt(f_bol_gloss_en.get(s, ""))

            # Resolver referentes e sujeito implícito
            ref_raw = clean_opt(f_referent.get(s, ""))
            ref_labels = []
            if ref_raw:
                for tok_id in ref_raw.split():
                    ts = xml_id_to_slot.get(tok_id, 0)
                    if ts > 0:
                        lbl = format_node_label(ts)
                        if lbl and lbl not in ref_labels:
                            ref_labels.append(lbl)
            ref_str = "; ".join(ref_labels[:4])

            subj_edges = f_subjref.get(s, [])
            subj_labels = []
            for tn, _ in subj_edges[:4]:
                if 1 <= tn <= max_slot:
                    lbl = format_node_label(tn)
                    if lbl and lbl not in subj_labels:
                        subj_labels.append(lbl)
            subj_str = "; ".join(subj_labels)

            frame_edges = f_frame.get(s, [])
            frame_parts = []
            for tn, role_code in frame_edges[:6]:
                if 1 <= tn <= max_slot:
                    surf_t = clean_ws(f_text.get(tn, ""))
                    if surf_t:
                        frame_parts.append(f"{role_code}:{surf_t}" if role_code else surf_t)
            frame_str = " | ".join(frame_parts)

            token_rows.append((
                s, b, c, v, pos_idx,
                clean_ws(f_text.get(s, "")),
                f_before.get(s, ""),
                f_after.get(s, " "),
                clean_ws(f_unaccent.get(s, "")),
                clean_ws(f_lemma.get(s, "")),
                clean_opt(f_lemma_dict.get(s, "")),
                clean_ws(f_translit.get(s, "")),
                format_strong_greek(f_strong.get(s, "")),
                clean_opt(f_ln.get(s, "")),
                clean_opt(f_domain.get(s, "")),
                clean_opt(f_sp.get(s, "")),
                clean_opt(f_cls.get(s, "")),
                clean_opt(f_morph.get(s, "")),
                clean_opt(f_case.get(s, "")),
                clean_opt(f_number.get(s, "")),
                clean_opt(f_gender.get(s, "")),
                clean_opt(f_person.get(s, "")),
                clean_opt(f_tense.get(s, "")),
                clean_opt(f_voice.get(s, "")),
                clean_opt(f_mood.get(s, "")),
                clean_opt(f_degree.get(s, "")),
                clean_opt(f_role_w.get(s, "")),
                clean_opt(f_func_w.get(s, "")),
                g_pt,
                g_en,
                clean_opt(f_trans_en.get(s, "")),
                crit_s,
                var_s,
                1 if clean_ws(f_disc.get(s, "")) == "1" else 0,
                to_int(f_freq_rank.get(s, "")),
                to_int(f_lemma_occ.get(s, "")),
                clean_opt(f_declension.get(s, "")),
                clean_opt(f_verb_type.get(s, "")),
                ref_str,
                subj_str,
                frame_str,
            ))

        verse_rows.append((
            b, c, v,
            reconstruct_text(slots),
            len(slots),
            verse_clause_counts.get(bcv, 0),
            verse_phrase_counts.get(bcv, 0),
            syn_key,
            syn_ch,
            syn_ev,
            has_crit,
            has_var,
        ))

        book_chaps.setdefault(b, set()).add(c)
        book_verses_cnt[b] = book_verses_cnt.get(b, 0) + 1
        book_words_cnt[b] = book_words_cnt.get(b, 0) + len(slots)

    # Compactar passagens da Sinopse de Kurt Aland em intervalos contíguos reais por Evangelho
    def synop_sort_key(item: tuple[str, dict]) -> tuple[int, int, str]:
        ev = item[1]
        ch_n = to_int(ev.get("synop_chapter_nr") or ev.get("synop_section_no"), 999999)
        ev_n = to_int(ev.get("synop_event_nr") or item[0], 999999)
        if ev_nr_resets_per_chapter:
            return (ch_n, ev_n, item[0])
        return (ev_n, ch_n, item[0])

    synop_rows = []
    for syn_key, ev in sorted(synop_events_map.items(), key=synop_sort_key):
        passages = []
        for bk_num in sorted(ev["books"].keys()):
            pairs = sorted(set(ev["books"][bk_num]))
            bpt = NT_BOOK_META.get(bk_num, ("", "", f"Livro {bk_num}"))[2]

            # Separar em blocos contíguos pela ordem real dos versículos presentes em N1904
            spans: list[list[tuple[int, int]]] = []
            for (cc, vv) in pairs:
                if not spans:
                    spans.append([(cc, vv)])
                else:
                    pc, pv = spans[-1][-1]
                    prev_seq = bcv_seq_in_book.get((bk_num, pc, pv), -10)
                    cur_seq = bcv_seq_in_book.get((bk_num, cc, vv), -1)
                    if cur_seq == prev_seq + 1:
                        spans[-1].append((cc, vv))
                    else:
                        spans.append([(cc, vv)])

            for sp in spans:
                start_c, start_v = sp[0]
                end_c, end_v = sp[-1]
                if start_c == end_c and start_v == end_v:
                    ref_lbl = f"{bpt} {start_c}:{start_v}"
                elif start_c == end_c:
                    ref_lbl = f"{bpt} {start_c}:{start_v}–{end_v}"
                else:
                    ref_lbl = f"{bpt} {start_c}:{start_v}–{end_c}:{end_v}"
                passages.append({
                    "book": bk_num,
                    "chapter": start_c,
                    "verse": start_v,
                    "endChapter": end_c,
                    "endVerse": end_v,
                    "label": ref_lbl,
                })

        synop_rows.append((
            syn_key,
            ev["synop_section_no"],
            ev["synop_chapter_nr"],
            ev["synop_chapter"],
            ev["synop_event_nr"],
            ev["synop_event"],
            json.dumps(passages, ensure_ascii=False),
        ))

    book_rows = []
    for bnum in sorted(book_verses_cnt.keys()):
        bcode, ben, bpt = NT_BOOK_META.get(bnum, (f"B{bnum}", f"Book {bnum}", f"Livro {bnum}"))
        book_rows.append((
            bnum, bcode, ben, bpt,
            len(book_chaps.get(bnum, set())),
            book_verses_cnt.get(bnum, 0),
            book_words_cnt.get(bnum, 0),
        ))

    # 7. Gravar SQLite isolado
    if output_db.exists():
        output_db.unlink()
    output_db.parent.mkdir(parents=True, exist_ok=True)

    conn = sqlite3.connect(str(output_db))
    init_sqlite_schema(conn)
    cur = conn.cursor()

    cur.executemany(
        """
        INSERT INTO n1904_books (
            book_num, code, name_en, name_pt, chapters_count, verses_count, words_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        book_rows,
    )
    cur.executemany(
        """
        INSERT INTO n1904_verses (
            book, chapter, verse, text_greek, words_count, clauses_count, phrases_count,
            synop_no, synop_chapter, synop_event, has_critical_sign, has_variant
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        verse_rows,
    )
    cur.executemany(
        """
        INSERT INTO n1904_tokens (
            node, book, chapter, verse, word_pos, surface, before_txt, after_txt, unaccent,
            lemma, lemma_dict, translit, strong, ln, domain, sp, cls, morph,
            case_val, number_val, gender_val, person_val, tense_val, voice_val, mood_val, degree_val,
            role, func, gloss_pt, gloss_en, trans_en, critical_sign, variant_flag, discontinuous,
            freq_rank, lemma_occ, declension, verb_type, referent_str, subjref_str, frame_str
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        token_rows,
    )
    cur.executemany(
        """
        INSERT INTO n1904_clauses (
            clause_node, book, chapter, verse, clause_idx, clause_type, cltype, crule,
            rule, typ, junction, articular, text_greek, phrases_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        clause_rows,
    )
    cur.executemany(
        """
        INSERT INTO n1904_synop_events (
            synop_no, synop_section_no, synop_chapter_nr, synop_chapter,
            synop_event_nr, synop_event, passages_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        synop_rows,
    )

    create_indexes(conn)

    meta_rows = [
        ("project_id", "centerblc_n1904"),
        ("display_name", "Nestle 1904 (TF)"),
        ("author", "CenterBLC (Andrews University) & ETCBC"),
        ("license", "MIT"),
        ("repo_url", repo_url),
        ("edition", "Nestle 1904 GNT Text-Fabric 1.0.0 + BOLcomplement"),
        ("language", "grc"),
        ("testament", "NT"),
        ("schema_version", "2"),
        ("built_at", datetime.datetime.now(datetime.timezone.utc).isoformat()),
        ("books_count", str(len(book_rows))),
        ("verses_count", str(len(verse_rows))),
        ("tokens_count", str(len(token_rows))),
        ("clauses_count", str(len(clause_rows))),
        ("synop_events_count", str(len(synop_rows))),
        ("pt_gloss_count", str(pt_gloss_filled)),
    ]
    cur.executemany("INSERT INTO source_meta (key, value) VALUES (?, ?)", meta_rows)
    conn.commit()
    cur.execute("VACUUM")
    conn.close()

    size_mb = output_db.stat().st_size / (1024 * 1024)
    print(
        f"[CenterBLC-N1904] Concluído com sucesso: {output_db} ({size_mb:.2f} MB | "
        f"Livros={len(book_rows)}, Versículos={len(verse_rows)}, Palavras={len(token_rows)}, "
        f"Orações={len(clause_rows)}, GlosasPT={pt_gloss_filled}, SinopseAland={len(synop_rows)})"
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Compila CenterBLC Nestle 1904 Text-Fabric 1.0.0 + BOLcomplement em SQLite isolado.")
    parser.add_argument("--repo-dir", required=True, help="Caminho do clone local de CenterBLC/N1904")
    parser.add_argument("--output", required=True, help="Caminho de saída do arquivo centerblc_n1904.db")
    parser.add_argument("--repo-url", default="https://github.com/CenterBLC/N1904.git")
    args = parser.parse_args()
    build_database(Path(args.repo_dir).resolve(), Path(args.output).resolve(), args.repo_url)


if __name__ == "__main__":
    main()

# FIM build_centerblc_n1904.py

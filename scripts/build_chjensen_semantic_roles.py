#!/usr/bin/env python3
"""
Compilador independente do banco SQLite `semantic_roles_bh.db` (v3 — alinhamento exato Text-Fabric + Repositório Completo).
Fonte única e exclusiva: Christian Højgaard Jensen (Vrije Universiteit Amsterdam) — `ch-jensen/semantic-roles`.
Licença da fonte: CC BY-NC 4.0 (Attribution-NonCommercial 4.0 International).

Correção v3:
- Preserva linhas vazias após o cabeçalho em `iter_tf_data_lines()` (artigos assimilados em `g_word_utf8.tf`
  e prefixos sem espaço em `trailer_utf8.tf`), garantindo 100% de alinhamento dos 426.584 slots do BHSA `tf/c`.
- Corrige a junção de prefixos hebraicos em `get_hebrew_text()` usando `""` como fallback de `trailer_utf8`.

Isolamento por autor:
- Grava exclusivamente `semantic_roles_bh.db` com `project_id = chjensen_semantic_roles` em `source_meta`.
- Consolida as versões finais de todos os datasets do repositório (sem duplicar rascunhos intermediários):
  1. `sr_clauses` + `sr_roles`   -> Hierarquia de Papéis Cognitivos, Volição, Instigação e Afetação (Lev 17–26)
  2. `sr_aktionsart`             -> Dinamicidade (`dyna.tf`) e Causação (`caus.tf`) verbais nos 39 livros do AT
  3. `sr_loc_dir`                -> Complementos Locativos/Direcionais (`corpus_analysis_loc_dir_annotated_FINAL_4` + correções)
  4. `sr_participles`            -> Particípios e ordem de palavras nos 39 livros do AT (`participles.csv`)
  5. `sr_collostructions`        -> Análise Colostrucional de verbos × preposições espaciais (`collostructional_analysis/`)
  6. `sr_verb_classes`           -> Classes semânticas verbais, causatividade lexical/morfológica e avaliação PCA
  7. `sr_verses` + `sr_books`    -> Índice unificado por versículo e livro para etiquetas rápidas na UI
"""

import argparse
import csv
import datetime
import json
import re
import sqlite3
from pathlib import Path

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
    "gen": 1, "genesis": 1,
    "exod": 2, "exodus": 2,
    "lev": 3, "leviticus": 3,
    "num": 4, "numbers": 4, "numeri": 4,
    "deut": 5, "deuteronomy": 5, "deuteronomium": 5,
    "josh": 6, "joshua": 6, "josua": 6,
    "judg": 7, "judges": 7, "judices": 7,
    "ruth": 8,
    "1sam": 9, "1samuel": 9, "samueli": 9, "samuelfirst": 9,
    "2sam": 10, "2samuel": 10, "samuelii": 10, "samuelsecond": 10,
    "1kgs": 11, "1kings": 11, "regesi": 11, "kingsfirst": 11,
    "2kgs": 12, "2kings": 12, "regesii": 12, "kingssecond": 12,
    "1chr": 13, "1chronicles": 13, "chronicai": 13, "chroniclesfirst": 13,
    "2chr": 14, "2chronicles": 14, "chronicaii": 14, "chroniclessecond": 14,
    "ezra": 15, "esra": 15,
    "neh": 16, "nehemiah": 16, "nehemia": 16,
    "esth": 17, "esther": 17,
    "job": 18, "iob": 18,
    "ps": 19, "psalm": 19, "psalms": 19, "psalmi": 19,
    "prov": 20, "proverbs": 20, "proverbia": 20,
    "eccl": 21, "ecclesiastes": 21, "qohelet": 21,
    "song": 22, "songofsongs": 22, "canticles": 22, "canticum": 22,
    "isa": 23, "isaiah": 23, "jesaia": 23,
    "jer": 24, "jeremiah": 24, "jeremia": 24,
    "lam": 25, "lamentations": 25, "threni": 25,
    "ezek": 26, "ezekiel": 26, "ezechiel": 26,
    "dan": 27, "daniel": 27,
    "hos": 28, "hosea": 28,
    "joel": 29,
    "amos": 30,
    "obad": 31, "obadiah": 31, "obadia": 31,
    "jonah": 32, "jona": 32,
    "mic": 33, "micah": 33, "micha": 33,
    "nah": 34, "nahum": 34,
    "hab": 35, "habakkuk": 35, "habakuk": 35,
    "zeph": 36, "zephaniah": 36, "zephania": 36,
    "hag": 37, "haggai": 37,
    "zech": 38, "zechariah": 38, "sacharia": 38,
    "mal": 39, "malachi": 39, "maleachi": 39,
}

COLLO_PATTERN_META = {
    "#-ה_final_h.csv": ("final_h", "־ָה", "He direcional (-ה)"),
    "#אל_to.csv": (">L", "אֶל", "Preposição אֶל (para / em direção a)"),
    "#ב_in.csv": ("B", "בְּ", "Preposição בְּ (em / dentro de)"),
    "#ל_to.csv": ("L", "לְ", "Preposição לְ (para / a)"),
    "#מן_from.csv": ("MN", "מִן", "Preposição מִן (de / desde)"),
    "#על_upon.csv": ("<L", "עַל", "Preposição עַל (sobre / acima de)"),
}


def clean_ws(val: object) -> str:
    return re.sub(r"\s+", " ", str(val if val is not None else "")).strip()


def to_int(val: object, default: int = 0) -> int:
    s = clean_ws(val)
    if not s:
        return default
    try:
        return int(float(s))
    except Exception:
        return default


def to_float(val: object, default: float = 0.0) -> float:
    s = clean_ws(val)
    if not s:
        return default
    if s.lower() in ("inf", "+inf", "infinity"):
        return 999999.0
    if s.lower() in ("-inf", "-infinity"):
        return -999999.0
    try:
        return float(s)
    except Exception:
        return default


def resolve_book(raw: object) -> int:
    s = clean_ws(raw)
    if not s:
        return 0
    if s.isdigit():
        n = int(s)
        return n if 1 <= n <= 39 else 0
    key = re.sub(r"[^a-z0-9]+", "", s.lower())
    return OT_BOOK_ALIASES.get(key, 0)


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
    slots = []
    for a, b in ranges:
        slots.extend(range(a, b + 1))
    return slots


def iter_tf_data_lines(path: Path):
    """
    Itera (node_start, node_end, value) de um arquivo Text-Fabric (.tf) em Python puro.
    IMPORTANTE: após a linha vazia que separa o cabeçalho do corpo, toda linha vazia
    representa um nó consecutivo com valor "" (ex.: artigos assimilados em g_word_utf8.tf
    e prefixos sem espaço em trailer_utf8.tf) e DEVE incrementar `cur`.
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


def load_tf_dict(
    path: Path,
    max_node: int | None = None,
    only_nodes: set[int] | None = None,
    skip_empty: bool = False,
) -> dict[int, str]:
    out: dict[int, str] = {}
    for a, b, val in iter_tf_data_lines(path):
        if max_node is not None and a > max_node:
            continue
        if skip_empty and val == "":
            continue
        if only_nodes is not None:
            if a == b:
                if a in only_nodes:
                    out[a] = val
            else:
                for n in range(a, b + 1):
                    if n in only_nodes:
                        out[n] = val
        else:
            hi = min(b, max_node) if max_node is not None else b
            for n in range(a, hi + 1):
                out[n] = val
    return out


class BhsaCoordinateResolver:
    """Resolve nós BHSA versão `c` (palavras, sintagmas e orações) para BCV + texto hebraico + glosas."""

    def __init__(self, bhsa_dir: Path, needed_nodes: set[int]) -> None:
        self.bhsa_dir = bhsa_dir
        self.max_slot = 0
        self.node_slots: dict[int, list[int]] = {}
        self.slot_book: list[int] = []
        self.slot_chapter: list[int] = []
        self.slot_verse: list[int] = []
        self.phrase_to_clause: dict[int, int] = {}

        self.g_word_utf8: dict[int, str] = {}
        self.trailer_utf8: dict[int, str] = {}
        self.lex: dict[int, str] = {}
        self.lex_utf8: dict[int, str] = {}
        self.gloss_by_node: dict[int, str] = {}
        self.gloss_by_lex: dict[str, str] = {}
        self.vs: dict[int, str] = {}
        self.vt: dict[int, str] = {}
        self.sp: dict[int, str] = {}
        self.p_function: dict[int, str] = {}

        self._load(needed_nodes)

    def _load(self, needed_nodes: set[int]) -> None:
        otype_path = self.bhsa_dir / "otype.tf"
        oslots_path = self.bhsa_dir / "oslots.tf"
        if not otype_path.exists() or not oslots_path.exists():
            raise FileNotFoundError(
                f"Arquivos BHSA tf/c não encontrados em {self.bhsa_dir} (esperados otype.tf e oslots.tf)."
            )

        print(f"[CHJensen] Carregando índice de coordenadas BHSA tf/c em {self.bhsa_dir}...")
        book_nodes: set[int] = set()
        chapter_nodes: set[int] = set()
        verse_nodes: set[int] = set()
        clause_nodes_all: set[int] = set()
        phrase_nodes_needed: set[int] = set()
        lex_nodes: set[int] = set()

        for a, b, otype in iter_tf_data_lines(otype_path):
            if otype == "word":
                if b > self.max_slot:
                    self.max_slot = b
            elif otype == "book":
                book_nodes.update(range(a, b + 1))
            elif otype == "chapter":
                chapter_nodes.update(range(a, b + 1))
            elif otype == "verse":
                verse_nodes.update(range(a, b + 1))
            elif otype == "clause":
                clause_nodes_all.update(range(a, b + 1))
            elif otype == "phrase":
                for n in range(a, b + 1):
                    if n in needed_nodes:
                        phrase_nodes_needed.add(n)
            elif otype == "lex":
                lex_nodes.update(range(a, b + 1))

        print(
            f"[CHJensen] BHSA tf/c -> max_slot={self.max_slot}, books={len(book_nodes)}, "
            f"chapters={len(chapter_nodes)}, verses={len(verse_nodes)}, needed_nodes={len(needed_nodes)}"
        )

        self.slot_book = [0] * (self.max_slot + 1)
        self.slot_chapter = [0] * (self.max_slot + 1)
        self.slot_verse = [0] * (self.max_slot + 1)

        book_feat = load_tf_dict(self.bhsa_dir / "book.tf", only_nodes=book_nodes, skip_empty=True)
        chap_feat = load_tf_dict(self.bhsa_dir / "chapter.tf", only_nodes=chapter_nodes, skip_empty=True)
        verse_feat = load_tf_dict(self.bhsa_dir / "verse.tf", only_nodes=verse_nodes, skip_empty=True)

        needed_phrase_slots: dict[int, int] = {}
        clause_slot_spans: list[tuple[int, int, int]] = []

        for a, b, spec in iter_tf_data_lines(oslots_path):
            if not spec:
                continue
            for n in range(a, b + 1):
                if n in book_nodes:
                    bnum = resolve_book(book_feat.get(n, ""))
                    if bnum:
                        for s1, s2 in parse_slot_spec(spec):
                            for s in range(s1, min(s2, self.max_slot) + 1):
                                self.slot_book[s] = bnum
                elif n in chapter_nodes:
                    cnum = to_int(chap_feat.get(n, ""))
                    if cnum:
                        for s1, s2 in parse_slot_spec(spec):
                            for s in range(s1, min(s2, self.max_slot) + 1):
                                self.slot_chapter[s] = cnum
                elif n in verse_nodes:
                    vnum = to_int(verse_feat.get(n, ""))
                    if vnum:
                        for s1, s2 in parse_slot_spec(spec):
                            for s in range(s1, min(s2, self.max_slot) + 1):
                                self.slot_verse[s] = vnum

                if n in needed_nodes:
                    ranges = parse_slot_spec(spec)
                    slots = expand_slot_ranges(ranges)
                    self.node_slots[n] = slots
                    if n in phrase_nodes_needed and slots:
                        needed_phrase_slots[slots[0]] = n

                if n in clause_nodes_all:
                    ranges = parse_slot_spec(spec)
                    if ranges:
                        clause_slot_spans.append((ranges[0][0], ranges[-1][1], n))

        # Mapear sintagmas necessários para a respetiva oração pai
        if needed_phrase_slots and clause_slot_spans:
            slot_to_cl: dict[int, int] = {}
            target_slots = set(needed_phrase_slots.keys())
            for s1, s2, cl_n in clause_slot_spans:
                for ts in list(target_slots):
                    if s1 <= ts <= s2:
                        slot_to_cl[ts] = cl_n
                        target_slots.discard(ts)
            for first_slot, phr_n in needed_phrase_slots.items():
                cl_n = slot_to_cl.get(first_slot, 0)
                if cl_n:
                    self.phrase_to_clause[phr_n] = cl_n

        # Carregar atributos lexicais/morfológicos das palavras (1..max_slot) preservando alinhamento exato
        self.g_word_utf8 = load_tf_dict(self.bhsa_dir / "g_word_utf8.tf", max_node=self.max_slot, skip_empty=False)
        self.trailer_utf8 = load_tf_dict(self.bhsa_dir / "trailer_utf8.tf", max_node=self.max_slot, skip_empty=False)
        self.lex_utf8 = load_tf_dict(self.bhsa_dir / "lex_utf8.tf", max_node=self.max_slot, skip_empty=True)
        self.vs = load_tf_dict(self.bhsa_dir / "vs.tf", max_node=self.max_slot, skip_empty=True)
        self.vt = load_tf_dict(self.bhsa_dir / "vt.tf", max_node=self.max_slot, skip_empty=True)
        self.sp = load_tf_dict(self.bhsa_dir / "sp.tf", max_node=self.max_slot, skip_empty=True)
        self.p_function = load_tf_dict(self.bhsa_dir / "function.tf", only_nodes=phrase_nodes_needed, skip_empty=True)

        # `lex.tf` existe em nós word e em nós lex; `gloss.tf` existe em nós lex (ou word)
        lex_all = load_tf_dict(self.bhsa_dir / "lex.tf", skip_empty=True)
        gloss_all = load_tf_dict(self.bhsa_dir / "gloss.tf", skip_empty=True)
        for n, lv in lex_all.items():
            if n <= self.max_slot:
                self.lex[n] = lv
            gv = gloss_all.get(n, "")
            if gv:
                self.gloss_by_node[n] = gv
                if lv and lv not in self.gloss_by_lex:
                    self.gloss_by_lex[lv] = gv
        for n, gv in gloss_all.items():
            if n <= self.max_slot and n not in self.gloss_by_node:
                self.gloss_by_node[n] = gv

        print(
            f"[CHJensen] BHSA atributos carregados -> palavras={len(self.g_word_utf8)}, "
            f"trailers={len(self.trailer_utf8)}, glosas_por_lema={len(self.gloss_by_lex)}, "
            f"nós_resolvidos={len(self.node_slots)}"
        )

    def get_bcv(self, node: int) -> tuple[int, int, int]:
        if node <= 0:
            return (0, 0, 0)
        slot = node if node <= self.max_slot else 0
        if slot == 0:
            slots = self.node_slots.get(node)
            if not slots:
                return (0, 0, 0)
            slot = slots[0]
        if slot <= 0 or slot > self.max_slot:
            return (0, 0, 0)
        return (self.slot_book[slot], self.slot_chapter[slot], self.slot_verse[slot])

    def get_hebrew_text(self, node: int) -> str:
        if node <= 0:
            return ""
        if node <= self.max_slot:
            return clean_ws(self.g_word_utf8.get(node, ""))
        slots = self.node_slots.get(node)
        if not slots:
            return ""
        parts = []
        for s in slots:
            w = self.g_word_utf8.get(s, "")
            tr = self.trailer_utf8.get(s, "")
            tr = tr.replace("\\n", " ").replace("\\t", " ")
            parts.append(w + tr)
        return clean_ws("".join(parts))

    def get_word_gloss(self, slot: int) -> str:
        g = self.gloss_by_node.get(slot, "")
        if g:
            return g
        lx = self.lex.get(slot, "")
        return self.gloss_by_lex.get(lx, "")

    def get_lex_gloss(self, lex_etcbc: str) -> str:
        if not lex_etcbc:
            return ""
        g = self.gloss_by_lex.get(lex_etcbc, "")
        if g:
            return g
        if not lex_etcbc.endswith("[") and not lex_etcbc.endswith("/"):
            return self.gloss_by_lex.get(lex_etcbc + "[", "") or self.gloss_by_lex.get(lex_etcbc + "/", "")
        return ""

    def get_node_gloss_summary(self, node: int) -> str:
        if node <= 0:
            return ""
        if node <= self.max_slot:
            return self.get_word_gloss(node)
        slots = self.node_slots.get(node)
        if not slots:
            return ""
        glosses = []
        for s in slots[:8]:
            g = self.get_word_gloss(s)
            if g and g not in ("<object marker>", "the"):
                glosses.append(g)
        return " ".join(glosses[:5]).strip()

    def get_node_head_lex(self, node: int) -> str:
        if node <= 0:
            return ""
        if node <= self.max_slot:
            return self.lex.get(node, "")
        slots = self.node_slots.get(node)
        if not slots:
            return ""
        for s in slots:
            if self.sp.get(s, "") in ("subs", "nmpr", "verb", "prps", "prde"):
                return self.lex.get(s, "")
        return self.lex.get(slots[0], "")

    def get_clause_predicate(self, clause_node: int) -> tuple[str, str, str, str]:
        """Retorna (pred_heb, pred_lex, pred_gloss, verb_stem) do verbo principal da oração."""
        slots = self.node_slots.get(clause_node)
        if not slots:
            return ("", "", "", "")
        for s in slots:
            if self.sp.get(s, "") == "verb":
                return (
                    clean_ws(self.g_word_utf8.get(s, "")),
                    self.lex.get(s, ""),
                    self.get_word_gloss(s),
                    self.vs.get(s, ""),
                )
        return ("", "", "", "")


def read_csv_rows(path: Path, delimiter: str = ",") -> list[dict]:
    if not path.exists():
        return []
    with path.open("r", encoding="utf-8-sig", errors="ignore", newline="") as fh:
        return list(csv.DictReader(fh, delimiter=delimiter))


def read_csv_raw_rows(path: Path, delimiter: str = ",") -> tuple[list[str], list[list[str]]]:
    if not path.exists():
        return ([], [])
    with path.open("r", encoding="utf-8-sig", errors="ignore", newline="") as fh:
        reader = csv.reader(fh, delimiter=delimiter)
        header = next(reader, [])
        rows = list(reader)
        return (header, rows)


def load_verb_classes(datasets_dir: Path) -> tuple[list[dict], dict[tuple[str, str], dict], dict[str, dict]]:
    """Consolida classes semânticas verbais, Aktionsart final, causatividade e PCA."""
    entries: dict[tuple[str, str], dict] = {}

    def ensure(lex: str, stem: str) -> dict:
        key = (lex, stem)
        if key not in entries:
            entries[key] = {
                "lex_etcbc": lex,
                "stem": stem,
                "aktionsart": "",
                "semantic_class": "",
                "causative_type": "",
                "pca_score": "",
                "pca_eval": "",
                "comment": "",
            }
        return entries[key]

    # 1. Lev17-26.Aktionsart_sta_act_final_1.csv (`<BD[_hif`, `act`)
    _, rows = read_csv_raw_rows(datasets_dir / "Lev17-26.Aktionsart_sta_act_final_1.csv")
    for r in rows:
        if len(r) < 2:
            continue
        raw_k = clean_ws(r[0])
        val = clean_ws(r[1]).lower()
        if "_" in raw_k:
            lx, st = raw_k.rsplit("_", 1)
        else:
            lx, st = raw_k, ""
        if lx:
            rec = ensure(lx, st)
            if val in ("act", "sta"):
                rec["aktionsart"] = val

    # 2. Lev17-26_Aktionsart_qal_corrected.csv
    for r in read_csv_rows(datasets_dir / "Lev17-26_Aktionsart_qal_corrected.csv"):
        lx = clean_ws(r.get("lex"))
        if not lx:
            continue
        rec = ensure(lx, "qal")
        ak = clean_ws(r.get("new_Aktionsart")).lower()
        if ak:
            rec["aktionsart"] = ak
        cls = clean_ws(r.get("class"))
        if cls:
            rec["semantic_class"] = cls
        cmt = clean_ws(r.get("comment"))
        if cmt:
            rec["comment"] = cmt

    # 3. Lev17-26_Aktionsart_other_stems_corrected.csv
    for r in read_csv_rows(datasets_dir / "Lev17-26_Aktionsart_other_stems_corrected.csv"):
        lx = clean_ws(r.get("lex"))
        if not lx:
            continue
        rec = ensure(lx, "other")
        ak = clean_ws(r.get("new_Aktionsart")).lower()
        if ak:
            rec["aktionsart"] = ak
        cls = clean_ws(r.get("class"))
        if cls:
            rec["semantic_class"] = cls
        cmt = clean_ws(r.get("comment"))
        if cmt:
            rec["comment"] = cmt

    # 4. Causativos lexicais e morfológicos
    for fname, ctype in (
        ("Lev17-26_lexical_causative.csv", "lexical"),
        ("Lev17-26_morphological_causitive.csv", "morphological"),
    ):
        _, c_rows = read_csv_raw_rows(datasets_dir / fname)
        for r in c_rows:
            if len(r) < 2:
                continue
            raw_k = clean_ws(r[0])
            flag = clean_ws(r[1]).lower()
            if flag != "caus":
                continue
            if "_" in raw_k:
                lx, st = raw_k.rsplit("_", 1)
            else:
                lx, st = raw_k, ""
            if lx:
                rec = ensure(lx, st)
                rec["causative_type"] = ctype if not rec["causative_type"] else f"{rec['causative_type']}/{ctype}"

    # 5. PCA avaliado (active_stative_verbs_pca_evaluated_2.csv, delimitador `;`)
    for r in read_csv_rows(datasets_dir / "active_stative_verbs_pca_evaluated_2.csv", delimiter=";"):
        raw_lex = clean_ws(r.get("Column4"))
        if "_" in raw_lex:
            _, lx = raw_lex.rsplit("_", 1)
        else:
            lx = raw_lex
        if not lx:
            continue
        rec = ensure(lx, "qal")
        ak = clean_ws(r.get("Column5")).lower()
        if ak and not rec["aktionsart"]:
            rec["aktionsart"] = "act" if ak.startswith("act") else ("sta" if ak.startswith("sta") else ak)
        rec["pca_score"] = clean_ws(r.get("Column3"))[:12]
        ev = clean_ws(r.get("Corrections")) or clean_ws(r.get("Column6"))
        if ev:
            rec["pca_eval"] = ev

    by_lex: dict[str, dict] = {}
    for (lx, _), rec in entries.items():
        if lx not in by_lex or (rec["semantic_class"] and not by_lex[lx]["semantic_class"]):
            by_lex[lx] = rec

    return (list(entries.values()), entries, by_lex)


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
        DROP TABLE IF EXISTS sr_aktionsart;
        DROP TABLE IF EXISTS sr_loc_dir;
        DROP TABLE IF EXISTS sr_participles;
        DROP TABLE IF EXISTS sr_collostructions;
        DROP TABLE IF EXISTS sr_verb_classes;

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
            roles_count INTEGER NOT NULL DEFAULT 0,
            aktionsart_count INTEGER NOT NULL DEFAULT 0,
            loc_dir_count INTEGER NOT NULL DEFAULT 0,
            participles_count INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE sr_verses (
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            clauses_count INTEGER NOT NULL DEFAULT 0,
            roles_count INTEGER NOT NULL DEFAULT 0,
            aktionsart_count INTEGER NOT NULL DEFAULT 0,
            loc_dir_count INTEGER NOT NULL DEFAULT 0,
            participles_count INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (book, chapter, verse)
        );

        CREATE TABLE sr_clauses (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            clause_idx INTEGER NOT NULL,
            clause_node INTEGER NOT NULL,
            predicate_heb TEXT NOT NULL DEFAULT '',
            predicate_lex TEXT NOT NULL DEFAULT '',
            predicate_gloss TEXT NOT NULL DEFAULT '',
            verb_stem TEXT NOT NULL DEFAULT '',
            clause_text TEXT NOT NULL DEFAULT '',
            comment TEXT NOT NULL DEFAULT '',
            roles_json TEXT NOT NULL DEFAULT '[]'
        );

        CREATE TABLE sr_roles (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            clause_node INTEGER NOT NULL DEFAULT 0,
            phrase_node INTEGER NOT NULL,
            macro_slot TEXT NOT NULL DEFAULT '',
            surface_heb TEXT NOT NULL DEFAULT '',
            lex_etcbc TEXT NOT NULL DEFAULT '',
            gloss_en TEXT NOT NULL DEFAULT '',
            phrase_func TEXT NOT NULL DEFAULT '',
            volition TEXT NOT NULL DEFAULT '',
            instigation TEXT NOT NULL DEFAULT '',
            affectedness TEXT NOT NULL DEFAULT '',
            negation TEXT NOT NULL DEFAULT '',
            role_orig TEXT NOT NULL DEFAULT '',
            role_final TEXT NOT NULL DEFAULT '',
            rank_orig INTEGER NOT NULL DEFAULT 0,
            rank_final INTEGER NOT NULL DEFAULT 0,
            predicate_lex TEXT NOT NULL DEFAULT '',
            comment TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE sr_aktionsart (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            word_node INTEGER NOT NULL,
            surface_heb TEXT NOT NULL DEFAULT '',
            lex_etcbc TEXT NOT NULL DEFAULT '',
            lemma_heb TEXT NOT NULL DEFAULT '',
            gloss_en TEXT NOT NULL DEFAULT '',
            verb_stem TEXT NOT NULL DEFAULT '',
            verb_tense TEXT NOT NULL DEFAULT '',
            dyna TEXT NOT NULL DEFAULT '',
            caus TEXT NOT NULL DEFAULT '',
            semantic_class TEXT NOT NULL DEFAULT '',
            comment TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE sr_loc_dir (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            clause_node INTEGER NOT NULL,
            phrase_node INTEGER NOT NULL,
            verb_lex TEXT NOT NULL DEFAULT '',
            verb_gloss TEXT NOT NULL DEFAULT '',
            phrase_heb TEXT NOT NULL DEFAULT '',
            phrase_gloss TEXT NOT NULL DEFAULT '',
            clause_text TEXT NOT NULL DEFAULT '',
            cmpl_type TEXT NOT NULL DEFAULT '',
            cmpl_func TEXT NOT NULL DEFAULT '',
            nhead TEXT NOT NULL DEFAULT '',
            label TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE sr_participles (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            word_node INTEGER NOT NULL,
            lang TEXT NOT NULL DEFAULT 'Hebrew',
            surface_heb TEXT NOT NULL DEFAULT '',
            lex_etcbc TEXT NOT NULL DEFAULT '',
            lemma_heb TEXT NOT NULL DEFAULT '',
            gloss_en TEXT NOT NULL DEFAULT '',
            stem TEXT NOT NULL DEFAULT '',
            tense TEXT NOT NULL DEFAULT '',
            func TEXT NOT NULL DEFAULT '',
            pdp TEXT NOT NULL DEFAULT '',
            word_order TEXT NOT NULL DEFAULT '',
            pred TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE sr_collostructions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            pattern_code TEXT NOT NULL,
            pattern_heb TEXT NOT NULL,
            pattern_label TEXT NOT NULL,
            verb_heb TEXT NOT NULL,
            verb_gloss TEXT NOT NULL DEFAULT '',
            freq_pattern INTEGER NOT NULL DEFAULT 0,
            freq_corpus INTEGER NOT NULL DEFAULT 0,
            p_value TEXT NOT NULL DEFAULT '',
            attraction REAL NOT NULL DEFAULT 0.0,
            reliance REAL NOT NULL DEFAULT 0.0,
            dp_attraction REAL NOT NULL DEFAULT 0.0,
            dp_reliance REAL NOT NULL DEFAULT 0.0,
            odds_ratio REAL NOT NULL DEFAULT 0.0
        );

        CREATE TABLE sr_verb_classes (
            lex_etcbc TEXT NOT NULL,
            stem TEXT NOT NULL,
            aktionsart TEXT NOT NULL DEFAULT '',
            semantic_class TEXT NOT NULL DEFAULT '',
            causative_type TEXT NOT NULL DEFAULT '',
            pca_score TEXT NOT NULL DEFAULT '',
            pca_eval TEXT NOT NULL DEFAULT '',
            comment TEXT NOT NULL DEFAULT '',
            PRIMARY KEY (lex_etcbc, stem)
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
        CREATE INDEX idx_sr_roles_final ON sr_roles (role_final);
        CREATE INDEX idx_sr_roles_pred ON sr_roles (predicate_lex);
        CREATE INDEX idx_sr_ak_bcv ON sr_aktionsart (book, chapter, verse);
        CREATE INDEX idx_sr_ak_lex ON sr_aktionsart (lex_etcbc);
        CREATE INDEX idx_sr_ak_dyna ON sr_aktionsart (dyna);
        CREATE INDEX idx_sr_loc_bcv ON sr_loc_dir (book, chapter, verse);
        CREATE INDEX idx_sr_loc_func ON sr_loc_dir (cmpl_func);
        CREATE INDEX idx_sr_loc_verb ON sr_loc_dir (verb_lex);
        CREATE INDEX idx_sr_ptc_bcv ON sr_participles (book, chapter, verse);
        CREATE INDEX idx_sr_ptc_lex ON sr_participles (lex_etcbc);
        CREATE INDEX idx_sr_collo_pat ON sr_collostructions (pattern_code);
        CREATE INDEX idx_sr_collo_verb ON sr_collostructions (verb_heb);
        """
    )
    conn.commit()


def build_database(repo_dir: Path, bhsa_dir: Path, output_db: Path, repo_url: str) -> None:
    datasets_dir = repo_dir / "datasets"
    collo_dir = repo_dir / "collostructional_analysis"
    tf_dir = repo_dir / "Aktionsart" / "tf" / "c"

    # 1. Ler os datasets finais primeiro para saber quais nós clause/phrase precisam de slots do BHSA
    vol_rows = read_csv_rows(datasets_dir / "Lev17-26.Volition_Affectedness_all_cor_4.csv")
    _, rank_raw_rows = read_csv_raw_rows(datasets_dir / "role_ranks_1.csv")
    inst_final_rows = read_csv_rows(datasets_dir / "Lev17-26.Instigation_final.csv")
    inst_pass_rows = read_csv_rows(datasets_dir / "Lev17-26.Instigation_passive_verbs.csv")
    inst_stat_rows = read_csv_rows(datasets_dir / "Lev17-26.Instigation_stative_verbs.csv")
    loc_final_rows = read_csv_rows(datasets_dir / "corpus_analysis_loc_dir_annotated_FINAL_4.csv")
    loc_corr_rows = read_csv_rows(datasets_dir / "corpus_analysis_loc_dir_annotated_FINAL_corrections1.csv")
    ptc_rows = read_csv_rows(datasets_dir / "participles.csv")

    dyna_map = load_tf_dict(tf_dir / "dyna.tf", skip_empty=True)
    caus_map = load_tf_dict(tf_dir / "caus.tf", skip_empty=True)
    print(f"[CHJensen] TF carregados -> dyna={len(dyna_map)}, caus={len(caus_map)}")

    needed_nodes: set[int] = set()

    # Coletar nós de Lev 17–26
    clause_meta_lev: dict[int, dict] = {}
    phrase_meta_lev: dict[int, dict] = {}

    for r in vol_rows:
        cl_n = to_int(r.get("clause"))
        if cl_n <= 0:
            continue
        needed_nodes.add(cl_n)
        lx = clean_ws(r.get("lex"))
        cmt = clean_ws(r.get("comment"))
        clause_meta_lev[cl_n] = {"lex": lx, "comment": cmt}

        for slot_label, p_col, v_col, a_col in (
            ("Actor", "Act_phr", "Act_vol", "Act_aff"),
            ("Undergoer 1", "Und1_phr", "Und1_vol", "Und1_aff"),
            ("Undergoer 2", "Und2_phr", "Und2_vol", "Und2_aff"),
        ):
            phr_n = to_int(r.get(p_col))
            if phr_n > 0:
                needed_nodes.add(phr_n)
                phrase_meta_lev[phr_n] = {
                    "clause": cl_n,
                    "macro_slot": slot_label,
                    "lex": lx,
                    "vol": clean_ws(r.get(v_col)),
                    "aff": clean_ws(r.get(a_col)),
                    "comment": cmt,
                }

    inst_by_phrase: dict[int, str] = {}
    for r in inst_final_rows:
        cl_n = to_int(r.get("clause"))
        phr_n = to_int(r.get("phr"))
        if cl_n > 0:
            needed_nodes.add(cl_n)
        if phr_n > 0:
            needed_nodes.add(phr_n)
            inst_by_phrase[phr_n] = clean_ws(r.get("Inst")) or "y"

    extra_clause_comments: dict[int, list[str]] = {}
    for src_rows in (inst_pass_rows, inst_stat_rows):
        for r in src_rows:
            cl_n = to_int(r.get("clause"))
            cmt = clean_ws(r.get("comment"))
            if cl_n > 0 and cmt:
                needed_nodes.add(cl_n)
                lst = extra_clause_comments.setdefault(cl_n, [])
                if cmt not in lst:
                    lst.append(cmt)

    # Coletar nós de role_ranks_1.csv
    role_rank_records: list[dict] = []
    for r in rank_raw_rows:
        if len(r) < 9:
            continue
        phr_n = to_int(r[0])
        if phr_n <= 0:
            continue
        needed_nodes.add(phr_n)
        role_rank_records.append({
            "phrase_node": phr_n,
            "vol": clean_ws(r[1]),
            "inst": clean_ws(r[2]),
            "aff": clean_ws(r[3]),
            "neg": clean_ws(r[4]),
            "role_orig": clean_ws(r[5]),
            "role_final": clean_ws(r[6]) or clean_ws(r[5]),
            "rank_final": to_int(r[7]),
            "rank_orig": to_int(r[8]),
        })

    # Consolidar loc_dir (FINAL_4 + overrides de FINAL_corrections1)
    loc_by_key: dict[tuple[int, int], dict] = {}
    for r in loc_final_rows:
        cl_n = to_int(r.get("clause"))
        phr_n = to_int(r.get("phrase"))
        if cl_n <= 0 or phr_n <= 0:
            continue
        needed_nodes.add(cl_n)
        needed_nodes.add(phr_n)
        loc_by_key[(cl_n, phr_n)] = {
            "clause_node": cl_n,
            "phrase_node": phr_n,
            "verb_lex": clean_ws(r.get("verb")),
            "cmpl_type": clean_ws(r.get("cmpl_type")),
            "cmpl_func": clean_ws(r.get("cmpl_func")),
            "nhead": clean_ws(r.get("nhead")),
            "label": clean_ws(r.get("label")),
        }

    for r in loc_corr_rows:
        cl_n = to_int(r.get("clause"))
        phr_n = to_int(r.get("phrase"))
        if cl_n <= 0 or phr_n <= 0:
            continue
        needed_nodes.add(cl_n)
        needed_nodes.add(phr_n)
        if (cl_n, phr_n) in loc_by_key:
            loc_by_key[(cl_n, phr_n)]["cmpl_type"] = clean_ws(r.get("cmpl_type")) or loc_by_key[(cl_n, phr_n)]["cmpl_type"]
            loc_by_key[(cl_n, phr_n)]["cmpl_func"] = clean_ws(r.get("cmpl_func")) or loc_by_key[(cl_n, phr_n)]["cmpl_func"]
        else:
            loc_by_key[(cl_n, phr_n)] = {
                "clause_node": cl_n,
                "phrase_node": phr_n,
                "verb_lex": clean_ws(r.get("verb")),
                "cmpl_type": clean_ws(r.get("cmpl_type")),
                "cmpl_func": clean_ws(r.get("cmpl_func")),
                "nhead": "",
                "label": f"{clean_ws(r.get('verb'))}_{clean_ws(r.get('cmpl_type'))}",
            }

    # 2. Carregar resolvedor de coordenadas BHSA tf/c
    bhsa = BhsaCoordinateResolver(bhsa_dir, needed_nodes)
    verb_class_list, verb_class_by_key, verb_class_by_lex = load_verb_classes(datasets_dir)

    # Estruturas de agregação por versículo e livro: [clauses, roles, aktionsart, loc_dir, participles]
    verse_stats: dict[tuple[int, int, int], list[int]] = {}

    def bump_verse(b: int, c: int, v: int, idx: int) -> None:
        if b < 1 or b > 39 or c < 1 or v < 1:
            return
        arr = verse_stats.get((b, c, v))
        if arr is None:
            arr = [0, 0, 0, 0, 0]
            verse_stats[(b, c, v)] = arr
        arr[idx] += 1

    # 3. Montar `sr_roles` e `sr_clauses` (Levítico 17–26)
    sr_roles_rows = []
    roles_by_clause: dict[int, list[dict]] = {}

    for rec in role_rank_records:
        phr_n = rec["phrase_node"]
        pmeta = phrase_meta_lev.get(phr_n, {})
        cl_n = pmeta.get("clause") or bhsa.phrase_to_clause.get(phr_n, 0)
        b, c, v = bhsa.get_bcv(phr_n)
        if b == 0 and cl_n > 0:
            b, c, v = bhsa.get_bcv(cl_n)
        if b < 1 or b > 39:
            continue

        surf_heb = bhsa.get_hebrew_text(phr_n)
        lex_etcbc = bhsa.get_node_head_lex(phr_n)
        gloss_en = bhsa.get_node_gloss_summary(phr_n)
        p_func = bhsa.p_function.get(phr_n, "")
        pred_lex = pmeta.get("lex", "")
        if not pred_lex and cl_n > 0:
            _, pred_lex, _, _ = bhsa.get_clause_predicate(cl_n)

        vol = rec["vol"] or pmeta.get("vol", "")
        inst = rec["inst"] or inst_by_phrase.get(phr_n, "")
        aff = rec["aff"] or pmeta.get("aff", "")
        cmt = pmeta.get("comment", "")

        sr_roles_rows.append((
            b, c, v, cl_n, phr_n,
            pmeta.get("macro_slot", ""),
            surf_heb, lex_etcbc, gloss_en, p_func,
            vol, inst, aff, rec["neg"],
            rec["role_orig"], rec["role_final"],
            rec["rank_orig"], rec["rank_final"],
            pred_lex, cmt,
        ))
        bump_verse(b, c, v, 1)

        if cl_n > 0:
            roles_by_clause.setdefault(cl_n, []).append({
                "phr": phr_n,
                "slot": pmeta.get("macro_slot", ""),
                "heb": surf_heb,
                "gloss": gloss_en,
                "fn": p_func,
                "role": rec["role_final"],
                "roleOrig": rec["role_orig"],
                "rank": rec["rank_final"],
                "vol": vol,
                "inst": inst,
                "aff": aff,
                "neg": rec["neg"],
            })

    all_lev_clauses = sorted(set(clause_meta_lev.keys()) | set(roles_by_clause.keys()) | set(extra_clause_comments.keys()))
    sr_clauses_rows = []
    clause_idx_per_bcv: dict[tuple[int, int, int], int] = {}

    for cl_n in all_lev_clauses:
        b, c, v = bhsa.get_bcv(cl_n)
        if b < 1 or b > 39:
            continue
        cl_idx = clause_idx_per_bcv.get((b, c, v), 0) + 1
        clause_idx_per_bcv[(b, c, v)] = cl_idx

        pred_heb, pred_lex_bhsa, pred_gloss, verb_stem = bhsa.get_clause_predicate(cl_n)
        cmeta = clause_meta_lev.get(cl_n, {})
        pred_lex = cmeta.get("lex") or pred_lex_bhsa
        if not pred_gloss and pred_lex:
            pred_gloss = bhsa.get_lex_gloss(pred_lex)

        comments = []
        if cmeta.get("comment"):
            comments.append(cmeta["comment"])
        for ec in extra_clause_comments.get(cl_n, []):
            if ec not in comments:
                comments.append(ec)

        cl_roles = roles_by_clause.get(cl_n, [])
        cl_roles.sort(key=lambda x: (-x["rank"], x["phr"]))

        sr_clauses_rows.append((
            b, c, v, cl_idx, cl_n,
            pred_heb, pred_lex, pred_gloss, verb_stem,
            bhsa.get_hebrew_text(cl_n),
            " | ".join(comments),
            json.dumps(cl_roles, ensure_ascii=False),
        ))
        bump_verse(b, c, v, 0)

    # 4. Montar `sr_aktionsart` (`dyna.tf` + `caus.tf` nos 39 livros)
    ak_nodes = sorted(set(dyna_map.keys()) | set(caus_map.keys()))
    sr_aktionsart_rows = []
    for wn in ak_nodes:
        b, c, v = bhsa.get_bcv(wn)
        if b < 1 or b > 39:
            continue
        lx = bhsa.lex.get(wn, "")
        st = bhsa.vs.get(wn, "")
        vc = verb_class_by_key.get((lx, st)) or verb_class_by_lex.get(lx)
        sr_aktionsart_rows.append((
            b, c, v, wn,
            clean_ws(bhsa.g_word_utf8.get(wn, "")),
            lx,
            clean_ws(bhsa.lex_utf8.get(wn, "")),
            bhsa.get_word_gloss(wn),
            st,
            bhsa.vt.get(wn, ""),
            dyna_map.get(wn, ""),
            caus_map.get(wn, ""),
            vc["semantic_class"] if vc else "",
            vc["comment"] if vc else "",
        ))
        bump_verse(b, c, v, 2)

    # 5. Montar `sr_loc_dir` (complementos locativos/direcionais)
    sr_loc_dir_rows = []
    for (_, _), item in sorted(loc_by_key.items()):
        cl_n = item["clause_node"]
        phr_n = item["phrase_node"]
        b, c, v = bhsa.get_bcv(phr_n)
        if b == 0:
            b, c, v = bhsa.get_bcv(cl_n)
        if b < 1 or b > 39:
            continue
        sr_loc_dir_rows.append((
            b, c, v, cl_n, phr_n,
            item["verb_lex"],
            bhsa.get_lex_gloss(item["verb_lex"]),
            bhsa.get_hebrew_text(phr_n),
            bhsa.get_node_gloss_summary(phr_n),
            bhsa.get_hebrew_text(cl_n),
            item["cmpl_type"],
            item["cmpl_func"],
            item["nhead"],
            item["label"],
        ))
        bump_verse(b, c, v, 3)

    # 6. Montar `sr_participles` (7.483 particípios nos 39 livros)
    sr_ptc_rows = []
    for r in ptc_rows:
        wn = to_int(r.get("node"))
        b = resolve_book(r.get("book"))
        c = to_int(r.get("chapter"))
        v = to_int(r.get("verse"))
        if (b < 1 or b > 39) and wn > 0:
            b, c, v = bhsa.get_bcv(wn)
        if b < 1 or b > 39 or c < 1 or v < 1:
            continue
        lx_raw = clean_ws(r.get("lex"))
        surf_heb = clean_ws(bhsa.g_word_utf8.get(wn, "")) if wn > 0 else ""
        lem_heb = clean_ws(bhsa.lex_utf8.get(wn, "")) if wn > 0 else ""
        gloss_en = bhsa.get_word_gloss(wn) if wn > 0 else bhsa.get_lex_gloss(lx_raw)
        sr_ptc_rows.append((
            b, c, v, wn,
            clean_ws(r.get("lang")) or "Hebrew",
            surf_heb,
            lx_raw,
            lem_heb,
            gloss_en,
            clean_ws(r.get("stem")),
            clean_ws(r.get("tense")),
            clean_ws(r.get("func")),
            clean_ws(r.get("pdp")),
            clean_ws(r.get("word_order")),
            clean_ws(r.get("pred")),
        ))
        bump_verse(b, c, v, 4)

    # 7. Montar `sr_collostructions` (6 padrões espaciais)
    sr_collo_rows = []
    if collo_dir.exists():
        for csv_path in sorted(collo_dir.glob("*.csv")):
            p_code, p_heb, p_label = COLLO_PATTERN_META.get(
                csv_path.name,
                (csv_path.stem, csv_path.stem, csv_path.stem),
            )
            _, c_rows = read_csv_raw_rows(csv_path)
            for row in c_rows:
                if len(row) < 9:
                    continue
                verb_cell = clean_ws(row[0])
                if not verb_cell:
                    continue
                parts = verb_cell.split(" ", 1)
                v_heb = parts[0].strip()
                v_gloss = parts[1].strip() if len(parts) > 1 else ""
                sr_collo_rows.append((
                    p_code, p_heb, p_label, v_heb, v_gloss,
                    to_int(row[1]),
                    to_int(row[2]),
                    clean_ws(row[3]),
                    to_float(row[4]),
                    to_float(row[5]),
                    to_float(row[6]),
                    to_float(row[7]),
                    to_float(row[8]),
                ))

    # 8. Gravar SQLite isolado
    if output_db.exists():
        output_db.unlink()
    output_db.parent.mkdir(parents=True, exist_ok=True)

    conn = sqlite3.connect(str(output_db))
    init_sqlite_schema(conn)
    cur = conn.cursor()

    cur.executemany(
        """
        INSERT INTO sr_clauses (
            book, chapter, verse, clause_idx, clause_node, predicate_heb, predicate_lex,
            predicate_gloss, verb_stem, clause_text, comment, roles_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        sr_clauses_rows,
    )
    cur.executemany(
        """
        INSERT INTO sr_roles (
            book, chapter, verse, clause_node, phrase_node, macro_slot,
            surface_heb, lex_etcbc, gloss_en, phrase_func,
            volition, instigation, affectedness, negation,
            role_orig, role_final, rank_orig, rank_final, predicate_lex, comment
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        sr_roles_rows,
    )
    cur.executemany(
        """
        INSERT INTO sr_aktionsart (
            book, chapter, verse, word_node, surface_heb, lex_etcbc, lemma_heb, gloss_en,
            verb_stem, verb_tense, dyna, caus, semantic_class, comment
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        sr_aktionsart_rows,
    )
    cur.executemany(
        """
        INSERT INTO sr_loc_dir (
            book, chapter, verse, clause_node, phrase_node, verb_lex, verb_gloss,
            phrase_heb, phrase_gloss, clause_text, cmpl_type, cmpl_func, nhead, label
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        sr_loc_dir_rows,
    )
    cur.executemany(
        """
        INSERT INTO sr_participles (
            book, chapter, verse, word_node, lang, surface_heb, lex_etcbc, lemma_heb,
            gloss_en, stem, tense, func, pdp, word_order, pred
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        sr_ptc_rows,
    )
    cur.executemany(
        """
        INSERT INTO sr_collostructions (
            pattern_code, pattern_heb, pattern_label, verb_heb, verb_gloss,
            freq_pattern, freq_corpus, p_value, attraction, reliance,
            dp_attraction, dp_reliance, odds_ratio
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        sr_collo_rows,
    )
    cur.executemany(
        """
        INSERT INTO sr_verb_classes (
            lex_etcbc, stem, aktionsart, semantic_class, causative_type,
            pca_score, pca_eval, comment
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        [
            (
                v["lex_etcbc"], v["stem"], v["aktionsart"], v["semantic_class"],
                v["causative_type"], v["pca_score"], v["pca_eval"], v["comment"],
            )
            for v in verb_class_list
        ],
    )

    verse_rows = []
    book_chaps: dict[int, set[int]] = {}
    book_totals: dict[int, list[int]] = {}
    for (b, c, v), arr in sorted(verse_stats.items()):
        verse_rows.append((b, c, v, arr[0], arr[1], arr[2], arr[3], arr[4]))
        book_chaps.setdefault(b, set()).add(c)
        bt = book_totals.setdefault(b, [0, 0, 0, 0, 0])
        bt[0] += 1
        bt[1] += arr[1]
        bt[2] += arr[2]
        bt[3] += arr[3]
        bt[4] += arr[4]

    cur.executemany(
        """
        INSERT INTO sr_verses (
            book, chapter, verse, clauses_count, roles_count,
            aktionsart_count, loc_dir_count, participles_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        verse_rows,
    )

    book_rows = []
    for bnum in sorted(book_totals.keys()):
        bcode, bpt = OT_BOOK_META.get(bnum, (f"B{bnum}", f"Livro {bnum}"))
        bt = book_totals[bnum]
        book_rows.append((bnum, bcode, bpt, len(book_chaps.get(bnum, set())), bt[0], bt[1], bt[2], bt[3], bt[4]))
    cur.executemany(
        """
        INSERT INTO sr_books (
            book_num, code, name_pt, chapters_count, verses_count,
            roles_count, aktionsart_count, loc_dir_count, participles_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        book_rows,
    )

    create_indexes(conn)

    total_annotations = len(sr_roles_rows) + len(sr_aktionsart_rows) + len(sr_loc_dir_rows) + len(sr_ptc_rows)
    meta_rows = [
        ("project_id", "chjensen_semantic_roles"),
        ("display_name", "Papéis Cognitivos (AT)"),
        ("author", "Christian Højgaard Jensen (Vrije Universiteit Amsterdam)"),
        ("license", "CC BY-NC 4.0"),
        ("repo_url", repo_url),
        ("edition", "Semantic Roles in Biblical Hebrew — Repositório Completo (C. H. Jensen)"),
        ("language", "hbo"),
        ("testament", "OT"),
        ("schema_version", "2"),
        ("built_at", datetime.datetime.now(datetime.timezone.utc).isoformat()),
        ("books_count", str(len(book_rows))),
        ("verses_count", str(len(verse_rows))),
        ("tokens_count", str(total_annotations)),
        ("clauses_count", str(len(sr_clauses_rows))),
        ("roles_count", str(len(sr_roles_rows))),
        ("aktionsart_count", str(len(sr_aktionsart_rows))),
        ("loc_dir_count", str(len(sr_loc_dir_rows))),
        ("participles_count", str(len(sr_ptc_rows))),
        ("collostructions_count", str(len(sr_collo_rows))),
        ("verb_classes_count", str(len(verb_class_list))),
    ]
    cur.executemany("INSERT INTO source_meta (key, value) VALUES (?, ?)", meta_rows)
    conn.commit()
    cur.execute("VACUUM")
    conn.close()

    size_mb = output_db.stat().st_size / (1024 * 1024)
    print(
        f"[CHJensen] Concluído com sucesso: {output_db} ({size_mb:.2f} MB | "
        f"Livros={len(book_rows)}, Versículos={len(verse_rows)}, Orações={len(sr_clauses_rows)}, "
        f"Papéis={len(sr_roles_rows)}, Aktionsart={len(sr_aktionsart_rows)}, "
        f"Loc/Dir={len(sr_loc_dir_rows)}, Particípios={len(sr_ptc_rows)}, "
        f"Colostruções={len(sr_collo_rows)}, ClassesVerbais={len(verb_class_list)})"
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Compila o repositório completo de C. H. Jensen em SQLite isolado.")
    parser.add_argument("--repo-dir", required=True, help="Caminho do clone local de ch-jensen/semantic-roles")
    parser.add_argument("--bhsa-dir", required=True, help="Caminho da pasta tf/c do ETCBC/bhsa")
    parser.add_argument("--output", required=True, help="Caminho de saída do arquivo semantic_roles_bh.db")
    parser.add_argument("--repo-url", default="https://github.com/ch-jensen/semantic-roles.git")
    args = parser.parse_args()
    build_database(
        Path(args.repo_dir).resolve(),
        Path(args.bhsa_dir).resolve(),
        Path(args.output).resolve(),
        args.repo_url,
    )


if __name__ == "__main__":
    main()

# FIM build_chjensen_semantic_roles.py

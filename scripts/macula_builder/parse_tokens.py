"""
Importadores de tokens (MACULA Hebrew WLC + MACULA Greek SBLGNT e Nestle 1904),
gerador automático de diferenças textuais (SBLGNT × Nestle 1904) e leitor das camadas
extras `sources/Clear/` (sinônimos, adjuntos circunstanciais e sentidos Clear).
"""

from __future__ import annotations

import csv
import json
import re
import sqlite3
import sys
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

from .schema import normalize_strong, parse_bcv_from_id_or_ref

try:
    csv.field_size_limit(min(sys.maxsize, 16 * 1024 * 1024))
except OverflowError:
    csv.field_size_limit(4 * 1024 * 1024)

BATCH_SIZE = 5000

INSERT_TOKEN_SQL = """
INSERT OR REPLACE INTO tokens (
  id, testament, edition, book, chapter, verse, pos_idx,
  surface, normalized, lemma, translit, strong, strong_ext,
  pos, morph, stem_or_tense, voice, mood, gram_case, person, number, gender,
  gloss_en, sense_id, sense_num, ln_code, domain_code, core_domain, contextual_domain,
  semantic_frame, subj_ref, participant_ref, ketiv_qere, adjunct_type, synonym_group,
  quote_depth
) VALUES (
  ?, ?, ?, ?, ?, ?, ?,
  ?, ?, ?, ?, ?, ?,
  ?, ?, ?, ?, ?, ?, ?, ?, ?,
  ?, ?, ?, ?, ?, ?, ?,
  ?, ?, ?, ?, ?, ?,
  0
)
"""


def _norm_col(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", str(name or "").strip().lower())


def _build_col_index(fieldnames: Sequence[str]) -> Dict[str, str]:
    idx: Dict[str, str] = {}
    for col in fieldnames:
        if not col:
            continue
        norm = _norm_col(col)
        if norm and norm not in idx:
            idx[norm] = col
    return idx


def _pick(row: Dict[str, str], col_map: Dict[str, str], aliases: Sequence[str]) -> str:
    for al in aliases:
        real_col = col_map.get(_norm_col(al))
        if real_col is not None:
            val = row.get(real_col)
            if val is not None:
                s = str(val).strip()
                if s and s.lower() not in ("none", "null", "na", "n/a", "-"):
                    return s
    return ""


def _strip_greek_diacritics_for_diff(text: str) -> str:
    """Normaliza forma grega apenas para comparar diferenças substanciais entre SBLGNT e Nestle 1904."""
    nfd = unicodedata.normalize("NFD", text or "")
    stripped = "".join(ch for ch in nfd if not unicodedata.combining(ch))
    cleaned = re.sub(r"[^\w\u0370-\u03FF\u1F00-\u1FFF]+", "", stripped).lower()
    return cleaned.replace("ς", "σ")


def import_macula_tsv(
    conn: sqlite3.Connection,
    tsv_path: Path,
    *,
    testament: str,
    edition: str,
) -> Dict[str, int]:
    """
    Importa `macula-hebrew.tsv`, `macula-greek-SBLGNT.tsv` ou `macula-greek-Nestle1904.tsv`.
    Detecta automaticamente variações nos nomes de colunas entre revisões do GitHub.
    """
    stats = {"rows_inserted": 0, "rows_skipped": 0, "verses_seen": 0}
    if not tsv_path or not tsv_path.is_file():
        return stats

    verses_set = set()
    batch: List[Tuple] = []
    pos_counters: Dict[Tuple[int, int, int], int] = defaultdict(int)

    with tsv_path.open("r", encoding="utf-8-sig", newline="") as fh:
        reader = csv.DictReader(fh, delimiter="\t")
        if not reader.fieldnames:
            return stats
        col_map = _build_col_index(reader.fieldnames)
        print(f"  [{edition}] Cabeçalhos detectados ({len(reader.fieldnames)}): {', '.join(reader.fieldnames[:14])}{'...' if len(reader.fieldnames) > 14 else ''}")

        for row in reader:
            raw_id = _pick(row, col_map, ("xml:id", "xmlid", "id", "clearid", "wordid"))
            raw_ref = _pick(row, col_map, ("ref", "reference", "bcv", "verse"))
            surface = _pick(row, col_map, ("text", "surface", "word", "greek", "hebrew", "unicode"))
            lemma = _pick(row, col_map, ("lemma", "stronglemma", "lex", "dictform"))
            normalized = _pick(row, col_map, ("normalized", "norm", "unpointed", "consonantal"))

            if not surface and not lemma and not raw_id:
                stats["rows_skipped"] += 1
                continue

            # Em hebraico WLC, artigos/morfemas assimilados (ex.: ה em בַּ) vêm sem `text`;
            # guardamos "(lema)" para nunca renderizar um chip em branco acima da glosa.
            if not surface:
                if lemma:
                    surface = f"({lemma})"
                elif normalized:
                    surface = f"({normalized})"

            book, chapter, verse, pos_idx = parse_bcv_from_id_or_ref(raw_id, raw_ref, 0)
            if book <= 0 or chapter <= 0 or verse <= 0:
                stats["rows_skipped"] += 1
                continue

            bcv_key = (book, chapter, verse)
            pos_counters[bcv_key] += 1
            if pos_idx <= 0:
                pos_idx = pos_counters[bcv_key]

            token_id = raw_id or f"{'o' if testament == 'OT' else 'n'}{book:02d}{chapter:03d}{verse:03d}{pos_idx:04d}"

            translit = _pick(row, col_map, ("transliteration", "translit", "beta"))

            raw_strong_ext = _pick(row, col_map, ("strongnumberx", "strongx"))
            raw_strong = _pick(row, col_map, ("strong", "strongs", "strongnumber")) or raw_strong_ext
            strong_norm = normalize_strong(raw_strong, testament)

            pos = _pick(row, col_map, ("class", "pos", "partofspeech"))
            morph = _pick(row, col_map, ("morph", "morphology", "parse"))

            if testament == "OT":
                stem_or_tense = _pick(row, col_map, ("stem", "binyan", "verbalstem", "tense"))
                gram_case = _pick(row, col_map, ("state", "type", "case"))
                voice = ""
                mood = _pick(row, col_map, ("mood", "aspect", "conjugation"))
            else:
                stem_or_tense = _pick(row, col_map, ("tense", "aspect"))
                voice = _pick(row, col_map, ("voice",))
                mood = _pick(row, col_map, ("mood",))
                gram_case = _pick(row, col_map, ("case", "gramcase"))

            person = _pick(row, col_map, ("person",))
            number = _pick(row, col_map, ("number",))
            gender = _pick(row, col_map, ("gender",))

            gloss_en = _pick(row, col_map, ("gloss", "english", "bereangloss", "cherithgloss", "en"))
            sense_id = _pick(row, col_map, ("sdbh", "wordsense", "sense", "senseid"))
            sense_num = _pick(row, col_map, ("sensenumber", "sensenum"))
            ln_code = _pick(row, col_map, ("ln", "louwnida"))
            domain_code = _pick(row, col_map, ("lexdomain", "domain", "semanticdomain"))
            core_domain = _pick(row, col_map, ("coredomain",))
            contextual_domain = _pick(row, col_map, ("contextualdomain",))

            semantic_frame = _pick(row, col_map, ("frame", "semanticframe"))
            subj_ref = _pick(row, col_map, ("subjref", "subjectref"))
            participant_ref = _pick(row, col_map, ("referent", "participantref", "participant"))
            ketiv_qere = _pick(row, col_map, ("qere", "ketiv", "ketivqere", "variant"))

            # Não misturar `role` sintático ('v','s','o') com `adjunct_type`
            adjunct_type = _pick(row, col_map, ("adjuncttype", "adjunct"))
            synonym_group = _pick(row, col_map, ("synonym", "synonymgroup"))

            batch.append((
                token_id, testament, edition, book, chapter, verse, pos_idx,
                surface, normalized, lemma, translit, strong_norm, raw_strong_ext,
                pos, morph, stem_or_tense, voice, mood, gram_case, person, number, gender,
                gloss_en, sense_id, sense_num, ln_code, domain_code, core_domain, contextual_domain,
                semantic_frame, subj_ref, participant_ref, ketiv_qere, adjunct_type, synonym_group,
            ))
            verses_set.add(bcv_key)

            if len(batch) >= BATCH_SIZE:
                conn.executemany(INSERT_TOKEN_SQL, batch)
                stats["rows_inserted"] += len(batch)
                batch.clear()

    if batch:
        conn.executemany(INSERT_TOKEN_SQL, batch)
        stats["rows_inserted"] += len(batch)
        batch.clear()

    conn.commit()
    stats["verses_seen"] = len(verses_set)
    return stats


def import_greek_clear_extras(
    conn: sqlite3.Connection,
    clear_sources_dir: Optional[Path],
) -> Dict[str, int]:
    """
    Lê as subpastas opcionais em `macula-greek/sources/Clear/`:
    - `synonyms/` -> tabela `greek_synonyms` + atualiza `tokens.synonym_group`
    - `adjunct-types/` -> tabela `greek_adjuncts` + atualiza `tokens.adjunct_type`
    - `wordsense/` -> enriquece `tokens.sense_id` quando vazio
    """
    stats = {"synonyms": 0, "adjuncts": 0, "wordsenses_updated": 0}
    if not clear_sources_dir or not clear_sources_dir.is_dir():
        return stats

    syn_dir = clear_sources_dir / "synonyms"
    if syn_dir.is_dir():
        syn_rows: List[Tuple[str, str, str, str, str]] = []
        lemma_to_group: Dict[str, str] = {}

        for f in sorted(syn_dir.rglob("*")):
            if not f.is_file():
                continue
            ext = f.suffix.lower()
            if ext in (".tsv", ".csv"):
                delim = "\t" if ext == ".tsv" else ","
                with f.open("r", encoding="utf-8-sig", newline="") as fh:
                    reader = csv.DictReader(fh, delimiter=delim)
                    if not reader.fieldnames:
                        continue
                    cmap = _build_col_index(reader.fieldnames)
                    for idx, row in enumerate(reader, 1):
                        gid = _pick(row, cmap, ("groupid", "group", "synonymgroup", "set", "id", "domain")) or f"{f.stem}_{idx}"
                        lemma = _pick(row, cmap, ("lemma", "word", "greek", "term"))
                        if not lemma:
                            continue
                        strong = normalize_strong(_pick(row, cmap, ("strong", "strongs")), "NT")
                        gloss = _pick(row, cmap, ("gloss", "english", "meaning", "definition"))
                        notes = _pick(row, cmap, ("notes", "note", "comment"))
                        syn_rows.append((gid, lemma, strong, gloss, notes))
                        lemma_to_group.setdefault(lemma, gid)
            elif ext == ".json":
                try:
                    data = json.loads(f.read_text(encoding="utf-8-sig"))
                except Exception:
                    continue
                if isinstance(data, dict):
                    for gid, members in data.items():
                        if isinstance(members, list):
                            for item in members:
                                if isinstance(item, str) and item.strip():
                                    lemma = item.strip()
                                    syn_rows.append((str(gid), lemma, "", "", ""))
                                    lemma_to_group.setdefault(lemma, str(gid))
                                elif isinstance(item, dict):
                                    lemma = str(item.get("lemma") or item.get("word") or "").strip()
                                    if lemma:
                                        syn_rows.append((
                                            str(gid),
                                            lemma,
                                            normalize_strong(str(item.get("strong") or ""), "NT"),
                                            str(item.get("gloss") or ""),
                                            str(item.get("notes") or ""),
                                        ))
                                        lemma_to_group.setdefault(lemma, str(gid))

        if syn_rows:
            conn.executemany(
                "INSERT OR REPLACE INTO greek_synonyms(group_id, lemma, strong, gloss_en, notes) VALUES (?, ?, ?, ?, ?)",
                syn_rows,
            )
            stats["synonyms"] = len(syn_rows)
            if lemma_to_group:
                conn.executemany(
                    "UPDATE tokens SET synonym_group = ? WHERE testament = 'NT' AND lemma = ? AND (synonym_group IS NULL OR synonym_group = '')",
                    [(gid, lem) for lem, gid in lemma_to_group.items()],
                )
            conn.commit()

    adj_dir = clear_sources_dir / "adjunct-types"
    if adj_dir.is_dir():
        adj_rows: List[Tuple[str, str, str]] = []
        token_to_adj: Dict[str, str] = {}

        for f in sorted(adj_dir.rglob("*")):
            if not f.is_file() or f.suffix.lower() not in (".tsv", ".csv"):
                continue
            delim = "\t" if f.suffix.lower() == ".tsv" else ","
            with f.open("r", encoding="utf-8-sig", newline="") as fh:
                reader = csv.DictReader(fh, delimiter=delim)
                if not reader.fieldnames:
                    continue
                cmap = _build_col_index(reader.fieldnames)
                for row in reader:
                    tid = _pick(row, cmap, ("xml:id", "id", "tokenid", "wordid", "nodeid", "sourceid", "clearid"))
                    atype = _pick(row, cmap, ("adjuncttype", "type", "category", "label", "semanticrole"))
                    subtype = _pick(row, cmap, ("subtype", "subcategory", "detail"))
                    if tid and atype:
                        adj_rows.append((tid, atype, subtype))
                        token_to_adj.setdefault(tid, atype)

        if adj_rows:
            conn.executemany(
                "INSERT OR REPLACE INTO greek_adjuncts(token_id, adjunct_type, subtype) VALUES (?, ?, ?)",
                adj_rows,
            )
            stats["adjuncts"] = len(adj_rows)
            conn.executemany(
                "UPDATE tokens SET adjunct_type = ? WHERE testament = 'NT' AND id = ? AND (adjunct_type IS NULL OR adjunct_type = '')",
                [(atype, tid) for tid, atype in token_to_adj.items()],
            )
            conn.commit()

    ws_dir = clear_sources_dir / "wordsense"
    if ws_dir.is_dir():
        ws_updates: List[Tuple[str, str]] = []
        for f in sorted(ws_dir.rglob("*")):
            if not f.is_file() or f.suffix.lower() not in (".tsv", ".csv"):
                continue
            delim = "\t" if f.suffix.lower() == ".tsv" else ","
            with f.open("r", encoding="utf-8-sig", newline="") as fh:
                reader = csv.DictReader(fh, delimiter=delim)
                if not reader.fieldnames:
                    continue
                cmap = _build_col_index(reader.fieldnames)
                for row in reader:
                    tid = _pick(row, cmap, ("xml:id", "id", "tokenid", "wordid", "clearid"))
                    sense = _pick(row, cmap, ("wordsense", "sense", "senseid", "gloss"))
                    if tid and sense:
                        ws_updates.append((sense, tid))
                        if len(ws_updates) >= BATCH_SIZE:
                            conn.executemany(
                                "UPDATE tokens SET sense_id = ? WHERE testament = 'NT' AND id = ? AND (sense_id IS NULL OR sense_id = '')",
                                ws_updates,
                            )
                            stats["wordsenses_updated"] += len(ws_updates)
                            ws_updates.clear()
        if ws_updates:
            conn.executemany(
                "UPDATE tokens SET sense_id = ? WHERE testament = 'NT' AND id = ? AND (sense_id IS NULL OR sense_id = '')",
                ws_updates,
            )
            stats["wordsenses_updated"] += len(ws_updates)
            ws_updates.clear()
        conn.commit()

    return stats


def build_greek_edition_diffs(conn: sqlite3.Connection) -> int:
    """
    Compara todos os versículos do Novo Testamento entre SBLGNT e Nestle 1904 já importados
    em `tokens` e grava na tabela `edition_diffs` apenas os versículos com diferenças reais.
    """
    cur = conn.cursor()

    def load_edition_verses(edition: str) -> Dict[Tuple[int, int, int], List[str]]:
        out: Dict[Tuple[int, int, int], List[str]] = defaultdict(list)
        for book, ch, v, surf in cur.execute(
            "SELECT book, chapter, verse, surface FROM tokens WHERE edition = ? ORDER BY book, chapter, verse, pos_idx",
            (edition,),
        ):
            out[(book, ch, v)].append(surf)
        return out

    sbl_map = load_edition_verses("SBLGNT")
    n1904_map = load_edition_verses("N1904")
    if not sbl_map or not n1904_map:
        return 0

    all_keys = sorted(set(sbl_map.keys()) | set(n1904_map.keys()))
    diff_rows: List[Tuple] = []

    for key in all_keys:
        sbl_words = sbl_map.get(key, [])
        n_words = n1904_map.get(key, [])

        sbl_norm = [_strip_greek_diacritics_for_diff(w) for w in sbl_words if _strip_greek_diacritics_for_diff(w)]
        n_norm = [_strip_greek_diacritics_for_diff(w) for w in n_words if _strip_greek_diacritics_for_diff(w)]

        if sbl_norm == n_norm:
            continue

        if not n_norm:
            diff_kind = "missing_in_n1904"
            sbl_only = sbl_words
            n_only = []
        elif not sbl_norm:
            diff_kind = "missing_in_sblgnt"
            sbl_only = []
            n_only = n_words
        else:
            c_sbl = Counter(sbl_norm)
            c_n = Counter(n_norm)
            if c_sbl == c_n:
                diff_kind = "order"
                sbl_only = []
                n_only = []
            else:
                diff_kind = "wording"
                sbl_only = list((c_sbl - c_n).elements())
                n_only = list((c_n - c_sbl).elements())

        book, ch, v = key
        diff_rows.append((
            book,
            ch,
            v,
            " ".join(sbl_words),
            " ".join(n_words),
            json.dumps(sbl_only, ensure_ascii=False),
            json.dumps(n_only, ensure_ascii=False),
            diff_kind,
        ))

    if diff_rows:
        conn.executemany(
            """
            INSERT OR REPLACE INTO edition_diffs (
              book, chapter, verse, sblgnt_text, n1904_text, sblgnt_only, n1904_only, diff_kind
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            diff_rows,
        )
        conn.commit()

    return len(diff_rows)


# FIM parse_tokens.py

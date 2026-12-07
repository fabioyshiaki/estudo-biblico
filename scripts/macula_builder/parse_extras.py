"""
Importadores complementares do ecossistema Clear-Bible para `macula_bible.db` (v4):
1. `nt-conditionals` (`nt-conditionals-sblgnt.json` e `nt-non-conditionals-sblgnt.json`)
   com normalização de diacríticos gregos (NFD) para classificar 1.ª–4.ª classes sem perder
   formas acentuadas como `εἴ`, `ἐάν` e `ἄν`;
2. `speaker-quotations` (`character_detail.semantic_data`, `SpeakerProjections-clear.json`
   e `alignment-quotations-clear.tsv`) com achatamento de objetos aninhados
   (`Alias`, `DefaultCharacterId`, `CharacterIds`, `QuoteType`, `StartVerse`, `EndVerse`,
   `Verses`), bloqueio definitivo contra gravação de JSON cru em `speaker_label`/`speaker_id`,
   deduplicação e cálculo estrito de aninhamento (não promove falas paralelas no mesmo versículo);
3. Árvores sintáticas `lowfat` (`WLC/lowfat/`, `SBLGNT/lowfat/` e `Nestle1904/lowfat/`)
   indexando TODOS os versículos abrangidos por cada `<sentence>` multi-versículo com `span`.
"""

from __future__ import annotations

import csv
import json
import re
import sqlite3
import sys
import unicodedata
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Set, Tuple

from .schema import parse_bcv_from_id_or_ref, resolve_book_id

try:
    csv.field_size_limit(min(sys.maxsize, 16 * 1024 * 1024))
except OverflowError:
    csv.field_size_limit(4 * 1024 * 1024)

BATCH_SIZE = 4000
XML_NS_ID = "{http://www.w3.org/XML/1998/namespace}id"

RE_REF_RANGE = re.compile(
    r"([1-3]?\s*[A-Za-z]{2,7})[\s.:_]+(\d{1,3})[\s.:_]+(\d{1,3})"
    r"(?:\s*[-–—]\s*(?:([1-3]?\s*[A-Za-z]{2,7})[\s.:_]+)?(?:(\d{1,3})[\s.:_]+)?(\d{1,3}))?"
)
RE_PURE_NUMERIC_ID = re.compile(r"^(\d{2})(\d{3})(\d{3})(\d{3,4})$")
RE_TOKEN_ID_FLEX = re.compile(r"^[onON]?(\d{2})(\d{3})(\d{3})(\d{3,4})$")
RE_BBCCCVVV = re.compile(r"^(\d{2})(\d{3})(\d{3})$")
RE_RAW_NUMERIC_LABEL = re.compile(r"^[onON]?\d{7,16}$")

QUOTE_PAYLOAD_KEYS = frozenset({
    "defaultcharacterid",
    "characterids",
    "speakerfcbh",
    "speakerreferentlabelclear",
    "startvs",
    "startverse",
})


def _norm_key(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", str(name or "").strip().lower())


def _strip_greek_diacritics(text: str) -> str:
    """Remove acentos e espíritos do grego politônico para casamento gramatical seguro."""
    nfd = unicodedata.normalize("NFD", str(text or ""))
    return "".join(ch for ch in nfd if not unicodedata.combining(ch)).lower().strip()


def _dict_ci_map(obj: Dict[str, Any]) -> Dict[str, Any]:
    out: Dict[str, Any] = {}
    for k, v in obj.items():
        nk = _norm_key(k)
        if nk and nk not in out:
            out[nk] = v
    return out


def _pick_any(cmap: Dict[str, Any], aliases: Sequence[str]) -> Any:
    for al in aliases:
        nk = _norm_key(al)
        if nk in cmap:
            val = cmap[nk]
            if val is not None and val != "" and val != []:
                return val
    return None


def _as_str(val: Any) -> str:
    """
    Converte valores escalares, listas ou dicts em texto limpo para exibição.
    Nunca serializa um dicionário inteiro como JSON cru (`{...}`) na saída.
    """
    if val is None:
        return ""
    if isinstance(val, str):
        s = val.strip()
        return "" if s.lower() in ("none", "null", "na", "n/a", "nan") else s
    if isinstance(val, (int, float, bool)):
        return str(val)
    if isinstance(val, list):
        parts = [_as_str(x) for x in val]
        cleaned = [p for p in parts if p]
        return ", ".join(cleaned)
    if isinstance(val, dict):
        for k in (
            "Alias", "alias",
            "DefaultCharacterId", "defaultCharacterId",
            "CharacterIds", "characterIds",
            "label", "name", "displayName",
            "text", "greek", "surface", "value", "ref", "id",
        ):
            if k in val and val[k]:
                extracted = _as_str(val[k])
                if extracted:
                    return extracted
        return ""
    return str(val).strip()


def _extract_token_ids(val: Any) -> List[str]:
    """Extrai lista ordenada de IDs de palavra (`xml:id` / `clearId`) de strings, listas ou dicts."""
    if val is None:
        return []
    out: List[str] = []
    seen: Set[str] = set()

    def push(raw: str) -> None:
        for part in re.split(r"[\s,;|]+", str(raw or "").strip()):
            tok = part.strip("[]()\"'")
            if not tok or tok in seen:
                continue
            seen.add(tok)
            out.append(tok)

    if isinstance(val, str):
        push(val)
    elif isinstance(val, list):
        for item in val:
            if isinstance(item, str):
                push(item)
            elif isinstance(item, dict):
                cm = _dict_ci_map(item)
                tid = _as_str(_pick_any(cm, (
                    "xml:id", "id", "wordid", "tokenid", "clearid", "maculaid",
                    "sourceid", "targetid", "ref", "start", "end"
                )))
                if tid:
                    push(tid)
            elif isinstance(item, list):
                for sub in _extract_token_ids(item):
                    push(sub)
    elif isinstance(val, dict):
        for v in val.values():
            for sub in _extract_token_ids(v):
                push(sub)
    return out


def _extract_clause_text(val: Any) -> str:
    """Converte prótase/apódose (string, lista de strings ou lista de dicts) em texto legível."""
    if val is None:
        return ""
    if isinstance(val, str):
        return val.strip()
    if isinstance(val, list):
        pieces: List[str] = []
        for item in val:
            if isinstance(item, str) and item.strip():
                pieces.append(item.strip())
            elif isinstance(item, dict):
                cm = _dict_ci_map(item)
                txt = _as_str(_pick_any(cm, ("text", "greek", "clause", "surface", "words", "value")))
                if txt:
                    pieces.append(txt)
        return " ; ".join(pieces)
    if isinstance(val, dict):
        return _as_str(val)
    return str(val).strip()


def _parse_ref_span(ref_val: Any) -> Tuple[int, int, int, int, int]:
    """
    Decodifica intervalo de referência bíblica a partir de string, lista ou dict, retornando:
    (book, chapter_start, verse_start, chapter_end, verse_end).
    """
    if not ref_val:
        return 0, 0, 0, 0, 0

    if isinstance(ref_val, list):
        coords: List[Tuple[int, int, int]] = []
        for item in ref_val:
            b, ch1, v1, ch2, v2 = _parse_ref_span(item)
            if 1 <= b <= 66 and ch1 >= 1 and v1 >= 1:
                coords.append((b, ch1, v1))
                if ch2 != ch1 or v2 != v1:
                    coords.append((b, ch2, v2))
        if not coords:
            return 0, 0, 0, 0, 0
        coords.sort()
        b0, ch1, v1 = coords[0]
        same_book = [c for c in coords if c[0] == b0]
        _, ch2, v2 = same_book[-1]
        return b0, ch1, v1, ch2, v2

    if isinstance(ref_val, dict):
        cm = _dict_ci_map(ref_val)
        b_raw = _as_str(_pick_any(cm, ("book", "bookid", "bookcode", "bk", "usfmbook")))
        ch_raw = _as_str(_pick_any(cm, ("chapter", "chap", "ch", "startchapter")))
        v_raw = _as_str(_pick_any(cm, ("verse", "vs", "v", "startverse")))
        if b_raw and ch_raw.isdigit() and v_raw.isdigit():
            b = int(b_raw) if b_raw.isdigit() else resolve_book_id(b_raw)
            ch1 = int(ch_raw)
            v1 = int(v_raw)
            ch2_raw = _as_str(_pick_any(cm, ("endchapter", "chapterend")))
            v2_raw = _as_str(_pick_any(cm, ("endverse", "verseend")))
            ch2 = int(ch2_raw) if ch2_raw.isdigit() else ch1
            v2 = int(v2_raw) if v2_raw.isdigit() else v1
            if 1 <= b <= 66 and ch1 >= 1 and v1 >= 1:
                return b, ch1, v1, max(ch1, ch2), max(v1, v2) if ch2 == ch1 else v2
        ref_str = _as_str(_pick_any(cm, ("startverse", "usfm", "osis", "ref", "reference", "bcv", "id", "clearid")))
        if ref_str:
            return _parse_ref_span(ref_str)
        return 0, 0, 0, 0, 0

    s = str(ref_val).strip()
    if not s:
        return 0, 0, 0, 0, 0

    s_clean = re.sub(r"[!#@]\d+.*$", "", s).strip()

    m = RE_REF_RANGE.search(s_clean)
    if m:
        b = resolve_book_id(m.group(1))
        ch1 = int(m.group(2))
        v1 = int(m.group(3))
        ch2 = int(m.group(5)) if m.group(5) else ch1
        v2 = int(m.group(6)) if m.group(6) else v1
        if 1 <= b <= 66 and ch1 >= 1 and v1 >= 1:
            return b, ch1, v1, max(ch1, ch2), max(v1, v2) if ch2 == ch1 else v2

    m_bcv = RE_BBCCCVVV.match(s_clean)
    if m_bcv:
        b, ch, v = int(m_bcv.group(1)), int(m_bcv.group(2)), int(m_bcv.group(3))
        if 1 <= b <= 66 and ch >= 1 and v >= 1:
            return b, ch, v, ch, v

    m_tok = RE_TOKEN_ID_FLEX.match(s_clean)
    if m_tok:
        b, ch, v = int(m_tok.group(1)), int(m_tok.group(2)), int(m_tok.group(3))
        if 1 <= b <= 66 and ch >= 1 and v >= 1:
            return b, ch, v, ch, v

    b, ch, v, _ = parse_bcv_from_id_or_ref(s_clean, s_clean, 0)
    if b > 0 and ch > 0 and v > 0:
        return b, ch, v, ch, v
    return 0, 0, 0, 0, 0


def _span_from_token_ids(token_ids: Sequence[str]) -> Tuple[int, int, int, int, int]:
    """Deduz (book, ch_start, v_start, ch_end, v_end) a partir de uma lista de `xml:id` MACULA."""
    coords: List[Tuple[int, int, int]] = []
    for tid in token_ids:
        b, ch, v, _, _ = _parse_ref_span(tid)
        if 1 <= b <= 66 and ch >= 1 and v >= 1:
            coords.append((b, ch, v))
    if not coords:
        return 0, 0, 0, 0, 0
    coords.sort()
    b0, ch1, v1 = coords[0]
    same_book = [c for c in coords if c[0] == b0]
    _, ch2, v2 = same_book[-1]
    return b0, ch1, v1, ch2, v2


def _unpack_json_records(data: Any, preferred_keys: Sequence[str]) -> List[Dict[str, Any]]:
    """Normaliza estruturas JSON comuns (lista direta, objeto wrapper ou dicionário por ID)."""
    if isinstance(data, list):
        return [x for x in data if isinstance(x, dict)]
    if isinstance(data, dict):
        for k in preferred_keys:
            if k in data and isinstance(data[k], list):
                return [x for x in data[k] if isinstance(x, dict)]
        dict_vals = []
        for k, v in data.items():
            if isinstance(v, dict):
                merged = dict(v)
                merged.setdefault("_parent_key", str(k))
                dict_vals.append(merged)
            elif isinstance(v, list):
                for item in v:
                    if isinstance(item, dict):
                        merged = dict(item)
                        merged.setdefault("_parent_key", str(k))
                        dict_vals.append(merged)
        return dict_vals
    return []


def _expand_token_id_variants(raw_id: str) -> List[str]:
    """
    Gera variantes de ID para casar `alignment-quotations-clear.tsv` com `tokens.id`,
    cobrindo IDs numéricos puros (`010010030051` -> `o010010030051`, `40005003001` -> `n40005003001`).
    """
    tid = str(raw_id or "").strip()
    if not tid:
        return []
    out = [tid]
    m = RE_PURE_NUMERIC_ID.match(tid)
    if m:
        book_num = int(m.group(1))
        pref = "o" if book_num <= 39 else "n"
        out.append(f"{pref}{tid}")
        if pref == "o" and len(tid) == 11:
            out.append(f"o{tid}1")
    elif tid[0] in ("o", "n", "O", "N") and len(tid) >= 11:
        low_tid = tid[0].lower() + tid[1:]
        out.append(low_tid)
        out.append(tid[1:])
        if low_tid.startswith("o") and len(low_tid) == 12:
            out.append(low_tid + "1")
    return list(dict.fromkeys(out))


# =============================================================================
# 1. CLEAR-BIBLE / NT-CONDITIONALS
# =============================================================================

def _classify_conditional(
    raw_class: str,
    probability: str,
    notes: str,
    prot_text: str = "",
    apod_text: str = "",
) -> str:
    """Normaliza a classificação para: '1st' | '2nd' | '3rd' | '4th' | 'mixed' | 'implied' | 'other'."""
    combined = f"{raw_class} {probability} {notes}".lower()

    if "mixed" in combined or "mista" in combined:
        return "mixed"
    if "implied" in combined or "implicit" in combined:
        return "implied"
    if re.search(r"\b(1st|first|class\s*1|1ª)\b", combined) or "assumed true" in combined or "simple" in raw_class.lower():
        return "1st"
    if re.search(r"\b(2nd|second|class\s*2|2ª)\b", combined) or "contrary to fact" in combined or "counterfactual" in combined or "unreal" in combined:
        return "2nd"
    if re.search(r"\b(3rd|third|class\s*3|3ª)\b", combined) or "more probable" in combined or "eventual" in combined or "uncertain" in combined or "future" in probability.lower():
        return "3rd"
    if re.search(r"\b(4th|fourth|class\s*4|4ª)\b", combined) or "less probable" in combined or "remote" in combined or "optative" in combined:
        return "4th"

    p_low = probability.lower().strip()
    if p_low in ("true", "factual", "real", "assumed", "high", "realis"):
        return "1st"
    if p_low in ("false", "contrary", "counterfactual", "impossible", "irrealis"):
        return "2nd"
    if p_low in ("potential", "possible", "hypothetical", "general", "open", "generic", "predictive"):
        return "3rd"
    if p_low in ("unlikely", "remote", "low"):
        return "4th"

    # Heurística gramatical grega normalizada (sem acentos/espíritos politônicos)
    prot_norm = _strip_greek_diacritics(prot_text)
    apod_norm = _strip_greek_diacritics(apod_text)
    if re.search(r"(?:^|[\s,.;·(])(?:εαν|καν)(?:$|[\s,.;·)])", prot_norm):
        return "3rd"
    if re.search(r"(?:^|[\s,.;·(])(?:ει|ειπερ|ειγε)(?:$|[\s,.;·)])", prot_norm):
        if re.search(r"(?:^|[\s,.;·(])αν(?:$|[\s,.;·)])", apod_norm):
            return "2nd"
        return "1st"

    return "other"


def import_nt_conditionals(
    conn: sqlite3.Connection,
    cond_json_path: Optional[Path],
    non_cond_json_path: Optional[Path],
) -> Dict[str, int]:
    """Importa `nt-conditionals-sblgnt.json` e `nt-non-conditionals-sblgnt.json`."""
    stats = {"conditionals": 0, "non_conditionals": 0, "skipped": 0}

    if cond_json_path and cond_json_path.is_file():
        data = json.loads(cond_json_path.read_text(encoding="utf-8-sig"))
        records = _unpack_json_records(data, ("conditionals", "data", "items", "entries"))
        rows: List[Tuple] = []

        for idx, rec in enumerate(records, 1):
            cm = _dict_ci_map(rec)
            source_id = _as_str(_pick_any(cm, ("id", "conditionalid", "uid", "_parent_key"))) or f"cond_{idx}"
            ref_label = _as_str(_pick_any(cm, ("ref", "reference", "verse", "usfm", "passage", "bcv")))

            prot_ids = _extract_token_ids(_pick_any(cm, (
                "greek_protasis_words", "protasis_words", "protasis_token_ids",
                "protasis_ids", "protasiswords", "protasisids"
            )))
            apod_ids = _extract_token_ids(_pick_any(cm, (
                "greek_apodosis_words", "apodosis_words", "apodosis_token_ids",
                "apodosis_ids", "apodosiswords", "apodosisids"
            )))

            prot_text = _extract_clause_text(_pick_any(cm, (
                "greek_protases", "greek_protasis", "protasis_text", "protasis", "protases"
            )))
            apod_text = _extract_clause_text(_pick_any(cm, (
                "greek_apodoses", "greek_apodosis", "apodosis_text", "apodosis", "apodoses"
            )))

            raw_class = _as_str(_pick_any(cm, (
                "cond_class", "class", "conditional_class", "conditional_type",
                "type", "form", "category", "semantic_categories"
            )))
            probability = _as_str(_pick_any(cm, ("probability", "semantic_type", "reality", "epistemic", "modality")))
            time_orient = _as_str(_pick_any(cm, ("time_orientation", "time", "temporal", "tense_relation")))
            illoc_force = _as_str(_pick_any(cm, ("illocutionary_force", "illocutionary", "function", "pragmatic_function")))
            notes = _as_str(_pick_any(cm, ("notes", "note", "comment", "comments", "explanation", "translation_notes")))

            book, ch1, v1, _, v2 = _span_from_token_ids(prot_ids + apod_ids)
            if book <= 0:
                book, ch1, v1, _, v2 = _parse_ref_span(ref_label)
            if book <= 0:
                b_raw = _as_str(_pick_any(cm, ("book",)))
                ch_raw = _as_str(_pick_any(cm, ("chapter",)))
                v_raw = _as_str(_pick_any(cm, ("verse", "verse_start")))
                if b_raw and ch_raw.isdigit() and v_raw.isdigit():
                    book = resolve_book_id(b_raw)
                    ch1 = int(ch_raw)
                    v1 = int(v_raw)
                    v2 = v1

            if book <= 0 or ch1 <= 0 or v1 <= 0:
                stats["skipped"] += 1
                continue

            cond_class = _classify_conditional(raw_class, probability, notes, prot_text, apod_text)
            if not ref_label:
                ref_label = f"{book}:{ch1}:{v1}" if v2 == v1 else f"{book}:{ch1}:{v1}-{v2}"

            rows.append((
                source_id,
                book,
                ch1,
                v1,
                max(v1, v2),
                ref_label,
                cond_class,
                probability or raw_class,
                time_orient,
                illoc_force,
                json.dumps(prot_ids, ensure_ascii=False),
                json.dumps(apod_ids, ensure_ascii=False),
                prot_text,
                apod_text,
                notes,
            ))

        if rows:
            conn.executemany(
                """
                INSERT INTO nt_conditionals (
                  source_id, book, chapter, verse_start, verse_end, ref_label,
                  cond_class, probability, time_orientation, illocutionary_force,
                  protasis_token_ids, apodosis_token_ids, protasis_text, apodosis_text, notes
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                rows,
            )
            conn.commit()
            stats["conditionals"] = len(rows)

    if non_cond_json_path and non_cond_json_path.is_file():
        data = json.loads(non_cond_json_path.read_text(encoding="utf-8-sig"))
        records = _unpack_json_records(data, ("non_conditionals", "nonconditionals", "data", "items"))
        nc_rows: List[Tuple] = []

        for idx, rec in enumerate(records, 1):
            cm = _dict_ci_map(rec)
            source_id = _as_str(_pick_any(cm, ("id", "uid", "_parent_key"))) or f"noncond_{idx}"
            ref_label = _as_str(_pick_any(cm, ("ref", "reference", "verse", "usfm", "passage", "bcv")))
            token_ids = _extract_token_ids(_pick_any(cm, (
                "greek_words", "words", "token_ids", "word_ids", "greek_protasis_words", "ids"
            )))
            greek_text = _extract_clause_text(_pick_any(cm, (
                "greek_text", "greek", "text", "clause", "greek_clauses", "greek_protases"
            )))
            category = _as_str(_pick_any(cm, ("category", "type", "function", "classification", "label")))
            notes = _as_str(_pick_any(cm, ("notes", "note", "comment", "explanation")))

            book, ch1, v1, _, v2 = _span_from_token_ids(token_ids)
            if book <= 0:
                book, ch1, v1, _, v2 = _parse_ref_span(ref_label)
            if book <= 0 or ch1 <= 0 or v1 <= 0:
                stats["skipped"] += 1
                continue

            nc_rows.append((
                source_id,
                book,
                ch1,
                v1,
                max(v1, v2),
                ref_label or f"{book}:{ch1}:{v1}",
                category or "non_conditional",
                json.dumps(token_ids, ensure_ascii=False),
                greek_text,
                notes,
            ))

        if nc_rows:
            conn.executemany(
                """
                INSERT INTO nt_non_conditionals (
                  source_id, book, chapter, verse_start, verse_end, ref_label,
                  category, token_ids, greek_text, notes
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                nc_rows,
            )
            conn.commit()
            stats["non_conditionals"] = len(nc_rows)

    return stats


# =============================================================================
# 2. CLEAR-BIBLE / SPEAKER-QUOTATIONS (ACHATAMENTO DE SUBOBJETOS + ANINHAMENTO ESTRITO)
# =============================================================================

def _classify_speaker_kind(
    speaker_label: str,
    divinity: str = "",
    max_speakers: Optional[int] = None,
) -> str:
    low = (speaker_label or "").lower()
    div = (divinity or "").lower()

    if any(k in low for k in ("jesus", "christ", "messiah", "son of man", "lamb")):
        return "jesus"
    if any(k in low for k in ("angel", "gabriel", "michael", "cherub", "seraph")):
        return "angel"
    if div in ("y", "yes", "true", "1", "divine", "god") or any(
        k in low for k in ("god", "yhwh", "yahweh", "lord", "holy spirit", "spirit of god", "father", "almighty")
    ):
        return "divine"
    if any(k in low for k in ("satan", "devil", "serpent", "demon", "unclean spirit", "evil spirit", "pharisee", "sadducee", "scribe", "accuser")):
        return "adversary"
    if (max_speakers is not None and max_speakers > 1) or any(
        k in low for k in ("crowd", "multitude", "people", "disciples", "israelites", "soldiers", "elders", "jewish leaders", "men of", "women of", "servants", "followers")
    ):
        return "group"
    if low:
        return "human"
    return "other"


def _load_character_rows(path: Path) -> List[Dict[str, Any]]:
    if path.suffix.lower() == ".json":
        data = json.loads(path.read_text(encoding="utf-8-sig"))
        return _unpack_json_records(data, ("characters", "data", "items"))
    with path.open("r", encoding="utf-8-sig", newline="") as fh:
        delim = "\t" if path.suffix.lower() == ".tsv" else ","
        return [dict(r) for r in csv.DictReader(fh, delimiter=delim)]


def _is_quote_payload_dict(obj: Any) -> bool:
    if not isinstance(obj, dict) or not obj:
        return False
    nks = {_norm_key(k) for k in obj.keys()}
    return bool(nks & QUOTE_PAYLOAD_KEYS)


def _looks_like_speaker_record(obj: Dict[str, Any]) -> bool:
    """Identifica se um dict JSON é um registro folha de fala/projeção (direto ou com subobjeto Quote/Speaker)."""
    if not isinstance(obj, dict) or not obj:
        return False
    if _is_quote_payload_dict(obj):
        return True
    # Wrapper de projeção com subobjeto `{ "Speaker": {"StartVerse": ..., "Alias": ...}, ... }`
    if len(obj) <= 14:
        for val in obj.values():
            if _is_quote_payload_dict(val):
                return True
    nkeys = [_norm_key(k) for k in obj.keys()]
    has_speaker_key = any(
        ("speaker" in nk) or ("character" in nk) or (nk in ("who", "actor", "quoter"))
        for nk in nkeys
    )
    if has_speaker_key and len(obj) <= 24:
        return True
    has_quote_key = any(
        ("quote" in nk) or ("quotation" in nk) or ("delivery" in nk)
        for nk in nkeys
    )
    has_loc_key = any(
        nk in ("startvs", "endvs", "startverse", "endverse", "clearstart", "clearend", "clearid", "usfm", "ref", "reference", "bcv", "verse", "start", "end")
        for nk in nkeys
    )
    return has_quote_key and has_loc_key


def _flatten_speaker_record(rec: Dict[str, Any]) -> Dict[str, Any]:
    """
    Achata até 2 níveis de subobjetos dentro de um registro de fala, preservando
    campos do pai (ex.: `ClearStart`, `ClearEnd`, `Projection`) e promovendo campos
    do filho (`Alias`, `DefaultCharacterId`, `CharacterIds`, `QuoteType`, `StartVerse`, `EndVerse`, `Verses`).
    """
    merged: Dict[str, Any] = {}
    nested_dicts: List[Dict[str, Any]] = []

    for k, v in rec.items():
        if isinstance(v, dict):
            nested_dicts.append(v)
        else:
            merged[k] = v

    for sub in nested_dicts:
        for sk, sv in sub.items():
            if isinstance(sv, dict):
                for ssk, ssv in sv.items():
                    if not isinstance(ssv, dict):
                        merged.setdefault(ssk, ssv)
            else:
                merged.setdefault(sk, sv)

    return merged


def _collect_speaker_records_recursive(
    node: Any,
    path_keys: Tuple[str, ...],
    out: List[Tuple[Dict[str, Any], Tuple[str, ...]]],
    depth: int = 0,
) -> None:
    """Percorre recursivamente qualquer estrutura JSON de `SpeakerProjections-clear.json`."""
    if depth > 8:
        return
    if isinstance(node, list):
        for item in node:
            if isinstance(item, dict):
                if _looks_like_speaker_record(item):
                    out.append((item, path_keys))
                else:
                    _collect_speaker_records_recursive(item, path_keys, out, depth + 1)
            elif isinstance(item, list):
                _collect_speaker_records_recursive(item, path_keys, out, depth + 1)
    elif isinstance(node, dict):
        if depth > 0 and _looks_like_speaker_record(node):
            out.append((node, path_keys))
            return
        for k, v in node.items():
            if isinstance(v, (dict, list)):
                _collect_speaker_records_recursive(v, path_keys + (str(k),), out, depth + 1)


def _describe_json_sample(data: Any) -> str:
    """Gera um resumo compacto da estrutura do JSON para diagnóstico nos logs do GitHub Actions."""
    if isinstance(data, list):
        first = data[0] if data else None
        if isinstance(first, dict):
            return f"list[{len(data):,}] • keys={list(first.keys())[:14]} • sample={str(first)[:260]}"
        return f"list[{len(data):,}] • first_type={type(first).__name__}"
    if isinstance(data, dict):
        top_keys = list(data.keys())[:10]
        first_v = data[top_keys[0]] if top_keys else None
        sub_info = ""
        if isinstance(first_v, list) and first_v:
            sub_info = f" -> list[{len(first_v)}] sample={str(first_v[0])[:220]}"
        elif isinstance(first_v, dict):
            sub_keys = list(first_v.keys())[:10]
            sub_info = f" -> dict[{len(first_v)}] keys={sub_keys} sample={str(first_v)[:220]}"
        return f"dict[{len(data):,}] • top_keys={top_keys}{sub_info}"
    return f"type={type(data).__name__}"


def _extract_speaker_from_record(
    cm: Dict[str, Any],
    char_meta: Dict[str, Dict[str, Any]],
) -> Tuple[str, str, bool]:
    """
    Extrai `(speaker_id, speaker_label, has_explicit_alias)` de um registro já achatado.
    Nunca retorna texto que pareça JSON cru (`{...}`).
    """
    alias_val = _as_str(_pick_any(cm, ("alias",)))
    def_char_id = _as_str(_pick_any(cm, ("defaultcharacterid", "default_character_id")))
    char_ids_raw = _pick_any(cm, ("characterids", "character_ids"))
    char_ids_str = _as_str(char_ids_raw)

    explicit_label_keys = (
        "alias",
        "speakerreferentlabelclear", "speaker_referent_label_clear", "speakerreferentlabel",
        "defaultcharacterid", "default_character_id",
        "characterids", "character_ids",
        "speakerfcbh", "speaker_fcbh", "speakerlabel", "speakername", "charactername",
        "characterlabel", "altspeakerfcbh", "alt_speaker_fcbh", "altspeaker",
        "speaker", "character", "who", "quoter", "actor",
    )
    explicit_id_keys = (
        "defaultcharacterid", "default_character_id",
        "characterid", "character_id",
        "characterids", "character_ids",
        "speakerid", "speaker_id",
        "speakerreferentclear", "speaker_referent_clear",
        "speakerfcbh", "speaker",
    )

    candidates: List[str] = []
    for k in explicit_label_keys:
        val = _as_str(_pick_any(cm, (k,)))
        if val and not val.startswith("{"):
            candidates.append(val)

    if not candidates:
        for nk, raw_v in cm.items():
            if ("speaker" in nk or "character" in nk) and "count" not in nk and "max" not in nk:
                val = _as_str(raw_v)
                if val and not val.startswith("{"):
                    candidates.append(val)

    raw_id = _as_str(_pick_any(cm, explicit_id_keys))
    if raw_id.startswith("{"):
        raw_id = ""
    if not raw_id and def_char_id:
        raw_id = def_char_id
    if not raw_id and char_ids_str:
        raw_id = char_ids_str.split(",")[0].strip()

    chosen_label = ""
    has_explicit_alias = False

    if alias_val and not alias_val.startswith("{") and alias_val.lower() not in ("narrator", "narration", "none", "null", "na", "n/a", "-"):
        chosen_label = alias_val
        has_explicit_alias = True
    else:
        for cand in candidates:
            low = cand.lower()
            if low in ("narrator", "narration", "none", "null", "na", "n/a", "-", "0"):
                continue
            if low in char_meta and char_meta[low].get("name"):
                chosen_label = char_meta[low]["name"]
                if not raw_id:
                    raw_id = cand
                break
            if not RE_RAW_NUMERIC_LABEL.match(cand):
                chosen_label = cand
                break

    if not chosen_label and raw_id:
        cinfo = char_meta.get(raw_id.lower())
        if cinfo and cinfo.get("name"):
            chosen_label = cinfo["name"]
        elif not RE_RAW_NUMERIC_LABEL.match(raw_id):
            chosen_label = raw_id

    if not chosen_label or chosen_label.startswith("{") or chosen_label.lower() in ("narrator", "narration", "none", "null", "na", "n/a", "-"):
        return "", "", False

    speaker_id = (raw_id or chosen_label).split("|")[0].split(",")[0].strip()
    return speaker_id, chosen_label, has_explicit_alias


def _extract_span_from_speaker_record(
    flat_rec: Dict[str, Any],
    cm: Dict[str, Any],
    path_keys: Tuple[str, ...],
) -> Tuple[int, int, int, int, int, str, str, str]:
    """
    Extrai `(book, ch1, v1, ch2, v2, start_tid, end_tid, ref_lbl)` de um registro já achatado.
    """
    start_tid = _as_str(_pick_any(cm, (
        "clearstart", "clear_start", "starttokenid", "start_token_id",
        "startclearid", "start_id", "firsttoken", "projectionstart", "projection_start",
        "maculastart", "tokenstart", "clearid", "xml:id", "wordid", "tokenid", "maculaid", "sourceid",
    )))
    end_tid = _as_str(_pick_any(cm, (
        "clearend", "clear_end", "endtokenid", "end_token_id",
        "endclearid", "end_id", "lasttoken", "projectionend", "projection_end",
        "maculaend", "tokenend",
    )))

    all_tids = _extract_token_ids(_pick_any(cm, (
        "clearids", "tokenids", "wordids", "tokens", "words", "maculaids", "projection", "projections", "spans",
    )))
    if not start_tid and all_tids:
        start_tid = all_tids[0]
    if not end_tid and all_tids:
        end_tid = all_tids[-1]
    if start_tid and not end_tid:
        end_tid = start_tid

    start_ref_val = _pick_any(cm, (
        "startverse", "startvs", "start_vs", "startref", "start_ref", "start",
        "usfm", "osis", "bcv", "ref", "reference", "verse", "verseref", "passage", "key",
    ))
    end_ref_val = _pick_any(cm, (
        "endverse", "endvs", "end_vs", "endref", "end_ref", "end",
    ))
    verses_list_val = _pick_any(cm, ("verses",))

    # 1. Tenta via token IDs (mais preciso)
    book, ch1, v1, ch2, v2 = _span_from_token_ids([x for x in (start_tid, end_tid) if x])

    # 2. Tenta via StartVerse / EndVerse
    if book <= 0 and start_ref_val:
        book, ch1, v1, ch2, v2 = _parse_ref_span(start_ref_val)
        if end_ref_val:
            b_end, ce, ve, _, _ = _parse_ref_span(end_ref_val)
            if b_end == book and ce >= ch1:
                ch2, v2 = ce, ve

    if book <= 0 and verses_list_val:
        book, ch1, v1, ch2, v2 = _parse_ref_span(verses_list_val)

    if book <= 0 and end_ref_val:
        book, ch1, v1, ch2, v2 = _parse_ref_span(end_ref_val)

    # 3. Tenta via campos separados (book / chapter / verse)
    if book <= 0:
        b_raw = _as_str(_pick_any(cm, ("book", "bookid", "bookcode", "bk")))
        ch_raw = _as_str(_pick_any(cm, ("chapter", "chapterstart", "startchapter", "ch")))
        v_raw = _as_str(_pick_any(cm, ("verse", "versestart", "startverse", "vs")))
        if b_raw and ch_raw.isdigit() and v_raw.isdigit():
            book = int(b_raw) if b_raw.isdigit() else resolve_book_id(b_raw)
            ch1 = int(ch_raw)
            v1 = int(v_raw)
            ch2_raw = _as_str(_pick_any(cm, ("chapterend", "endchapter")))
            v2_raw = _as_str(_pick_any(cm, ("verseend", "endverse")))
            ch2 = int(ch2_raw) if ch2_raw.isdigit() else ch1
            v2 = int(v2_raw) if v2_raw.isdigit() else v1

    # 4. Tenta via chaves ancestrais do JSON
    if book <= 0 and path_keys:
        for pk in reversed(path_keys):
            pb, pc1, pv1, pc2, pv2 = _parse_ref_span(pk)
            if pb > 0 and pc1 > 0 and pv1 > 0:
                book, ch1, v1, ch2, v2 = pb, pc1, pv1, pc2, pv2
                if not start_tid and RE_TOKEN_ID_FLEX.match(pk.strip()):
                    start_tid = pk.strip()
                    end_tid = pk.strip()
                break
        if book <= 0 and len(path_keys) >= 3:
            b_try = resolve_book_id(path_keys[-3])
            if 1 <= b_try <= 66 and path_keys[-2].isdigit() and path_keys[-1].isdigit():
                book, ch1, v1 = b_try, int(path_keys[-2]), int(path_keys[-1])
                ch2, v2 = ch1, v1

    # 5. Último recurso: varre valores string do dict achatado
    if book <= 0:
        for raw_v in flat_rec.values():
            if isinstance(raw_v, str) and len(raw_v) <= 40:
                pb, pc1, pv1, pc2, pv2 = _parse_ref_span(raw_v)
                if pb > 0 and pc1 > 0 and pv1 > 0:
                    book, ch1, v1, ch2, v2 = pb, pc1, pv1, pc2, pv2
                    break

    start_ref_str = _as_str(start_ref_val)
    end_ref_str = _as_str(end_ref_val)
    ref_lbl = (
        start_ref_str
        if (start_ref_str and (not end_ref_str or end_ref_str == start_ref_str))
        else (f"{start_ref_str}-{end_ref_str}" if start_ref_str and end_ref_str else f"{book}:{ch1}:{v1}")
    )
    return book, ch1, v1, max(ch1, ch2), (max(v1, v2) if ch2 == ch1 else v2), start_tid, end_tid, ref_lbl


def _dedupe_and_merge_quotes(parsed_quots: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """
    Remove citações duplicadas exatas no mesmo intervalo/falante e, se houver mais de 30.000
    entradas granulares por palavra, aglutina entradas consecutivas contíguas.
    """
    deduped: List[Dict[str, Any]] = []
    seen: Set[Tuple] = set()
    for q in parsed_quots:
        key = (
            q["book"],
            q["ch1"],
            q["v1"],
            q["ch2"],
            q["v2"],
            q["speaker_label"].lower(),
            q["delivery"].lower(),
        )
        if key in seen:
            continue
        seen.add(key)
        deduped.append(q)

    if len(deduped) <= 30000:
        return deduped

    sorted_items = sorted(
        deduped,
        key=lambda q: (q["book"], q["ch1"], q["v1"], q["nesting"], q["idx"]),
    )
    merged: List[Dict[str, Any]] = []
    for item in sorted_items:
        if merged:
            prev = merged[-1]
            same_spk = (
                prev["book"] == item["book"]
                and prev["speaker_label"].lower() == item["speaker_label"].lower()
                and prev["nesting"] == item["nesting"]
            )
            contiguous = (
                (item["ch1"] == prev["ch2"] and item["v1"] <= prev["v2"] + 1)
                or (item["ch1"] == prev["ch2"] + 1 and item["v1"] == 1)
            )
            if same_spk and contiguous:
                if item["ch2"] > prev["ch2"] or (item["ch2"] == prev["ch2"] and item["v2"] > prev["v2"]):
                    prev["ch2"] = item["ch2"]
                    prev["v2"] = item["v2"]
                if item["end_tid"]:
                    prev["end_tid"] = item["end_tid"]
                continue
        merged.append(dict(item))
    return merged


def _infer_nesting_levels(quot_items: List[Dict[str, Any]]) -> None:
    """
    Dedução estrita do nível de citação aninhada (1, 2, 3...) quando `depth` não vem explícito:
    só incrementa o nível quando uma citação anterior engloba ESTRITAMENTE o intervalo atual
    (em versículos ou em token IDs), evitando promover falas paralelas no mesmo versículo
    (ex.: 1Co 3:4 "Seguidor de Apolo" e "Seguidor de Paulo") para Nível 2.
    """
    by_book: Dict[int, List[Dict[str, Any]]] = defaultdict(list)
    for item in quot_items:
        by_book[item["book"]].append(item)

    for book_items in by_book.values():
        book_items.sort(key=lambda x: (
            x["ch1"], x["v1"], -(x["ch2"] * 1000 + x["v2"]), x["idx"]
        ))
        active_stack: List[Dict[str, Any]] = []
        for item in book_items:
            s_pos = item["ch1"] * 1000 + item["v1"]
            e_pos = item["ch2"] * 1000 + item["v2"]
            active_stack = [prev for prev in active_stack if prev["_e_pos"] >= s_pos]

            if item["nesting"] <= 0:
                enclosing = 0
                for prev in active_stack:
                    strictly_larger_verses = (
                        prev["_s_pos"] <= s_pos
                        and prev["_e_pos"] >= e_pos
                        and (prev["_s_pos"] < s_pos or prev["_e_pos"] > e_pos)
                    )
                    strictly_larger_tokens = False
                    if (
                        not strictly_larger_verses
                        and prev["_s_pos"] == s_pos
                        and prev["_e_pos"] == e_pos
                        and prev["start_tid"]
                        and prev["end_tid"]
                        and item["start_tid"]
                        and item["end_tid"]
                    ):
                        strictly_larger_tokens = (
                            prev["start_tid"] <= item["start_tid"]
                            and prev["end_tid"] >= item["end_tid"]
                            and (prev["start_tid"] < item["start_tid"] or prev["end_tid"] > item["end_tid"])
                        )
                    if strictly_larger_verses or strictly_larger_tokens:
                        enclosing += 1
                item["nesting"] = max(1, min(4, enclosing + 1))

            item["_s_pos"] = s_pos
            item["_e_pos"] = e_pos
            active_stack.append(item)


def import_speaker_quotations(
    conn: sqlite3.Connection,
    characters_path: Optional[Path],
    projections_path: Optional[Path],
    alignment_tsv_path: Optional[Path],
) -> Dict[str, int]:
    """
    Importa:
    - Ficha de falantes (`speaker_characters`)
    - Projeções de falas e citações aninhadas (`speaker_quotations`)
    - Profundidade de citação por palavra (`tokens.quote_depth`) via `alignment-quotations-clear.tsv`
    """
    stats = {"characters": 0, "quotations": 0, "tokens_depth_updated": 0, "skipped": 0}
    char_meta: Dict[str, Dict[str, Any]] = {}

    # A. Ficha de falantes
    if characters_path and characters_path.is_file():
        raw_chars = _load_character_rows(characters_path)
        char_rows: List[Tuple] = []

        for rec in raw_chars:
            cm = _dict_ci_map(rec)
            cid = _as_str(_pick_any(cm, ("characterid", "character_id", "id", "speakerid", "_parent_key")))
            name = _as_str(_pick_any(cm, ("name", "label", "displayname", "character", "characterid"))) or cid
            if not cid and not name:
                continue
            cid = cid or name
            gender = _as_str(_pick_any(cm, ("gender", "sex")))
            age = _as_str(_pick_any(cm, ("age", "agegroup")))
            divinity = _as_str(_pick_any(cm, ("divinity", "isdivine", "divine")))
            max_spk_raw = _as_str(_pick_any(cm, ("maxspeakers", "max_speakers", "count")))
            max_spk = int(max_spk_raw) if max_spk_raw.isdigit() else None
            sdbh = _as_str(_pick_any(cm, ("sdbh",)))
            ln = _as_str(_pick_any(cm, ("louwnida", "ln")))
            aliases_raw = _pick_any(cm, ("aliases", "alias", "alternatenames"))
            aliases_list = aliases_raw if isinstance(aliases_raw, list) else ([_as_str(aliases_raw)] if aliases_raw else [])

            meta_obj = {
                "name": name,
                "divinity": divinity,
                "max_speakers": max_spk,
            }
            char_meta[cid.lower()] = meta_obj
            char_meta[name.lower()] = meta_obj
            for al in aliases_list:
                al_s = _as_str(al).lower()
                if al_s:
                    char_meta.setdefault(al_s, meta_obj)

            char_rows.append((
                cid,
                name,
                gender,
                age,
                divinity,
                max_spk,
                sdbh,
                ln,
                json.dumps(aliases_list, ensure_ascii=False),
            ))

        if char_rows:
            conn.executemany(
                """
                INSERT OR REPLACE INTO speaker_characters (
                  character_id, name, gender, age, divinity, max_speakers, sdbh, louw_nida, aliases_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                char_rows,
            )
            conn.commit()
            stats["characters"] = len(char_rows)

    # B. Projeções Clear (`SpeakerProjections-clear.json`)
    parsed_quots: List[Dict[str, Any]] = []
    if projections_path and projections_path.is_file():
        data = json.loads(projections_path.read_text(encoding="utf-8-sig"))
        print(f"  [SpeakerProjections] Estrutura: {_describe_json_sample(data)}")

        collected: List[Tuple[Dict[str, Any], Tuple[str, ...]]] = []
        _collect_speaker_records_recursive(data, (), collected, 0)
        if not collected:
            for rec in _unpack_json_records(data, ("quotations", "projections", "quotes", "data", "items")):
                pk = (str(rec.get("_parent_key", "")),) if rec.get("_parent_key") else ()
                collected.append((rec, pk))

        print(f"  [SpeakerProjections] {len(collected):,} registro(s) candidato(s) coletado(s)")
        if collected:
            flat_sample = _flatten_speaker_record(collected[0][0])
            print(f"  [SpeakerProjections] 1.º candidato achatado: keys={list(flat_sample.keys())[:16]} path={collected[0][1]}")

        for idx, (rec, path_keys) in enumerate(collected):
            flat_rec = _flatten_speaker_record(rec)
            cm = _dict_ci_map(flat_rec)

            speaker_id, chosen_label, has_alias = _extract_speaker_from_record(cm, char_meta)
            if not chosen_label:
                stats["skipped"] += 1
                continue

            book, ch1, v1, ch2, v2, start_tid, end_tid, ref_lbl = _extract_span_from_speaker_record(
                flat_rec, cm, path_keys
            )
            if book <= 0 or ch1 <= 0 or v1 <= 0:
                stats["skipped"] += 1
                continue

            depth_raw = _as_str(_pick_any(cm, ("depth", "nestinglevel", "nesting_level", "level", "quotelevel", "quotedepth")))
            explicit_depth = int(depth_raw) if depth_raw.isdigit() and int(depth_raw) >= 1 else 0

            quote_type = _as_str(_pick_any(cm, ("quotetype", "quote_type", "type")))
            quote_delivery = _as_str(_pick_any(cm, ("quotedelivery", "quote_delivery", "delivery", "deliverytype", "delivery_type")))
            delivery = " • ".join(p for p in (quote_type, quote_delivery) if p and p.lower() != "normal")

            cinfo = char_meta.get(speaker_id.lower()) or char_meta.get(chosen_label.lower()) or {}
            # Preserva alias explícito rico como "God (Yahweh)"; caso contrário usa o nome do catálogo
            final_label = chosen_label if has_alias else (cinfo.get("name") or chosen_label)
            spk_kind = _classify_speaker_kind(
                final_label,
                cinfo.get("divinity", ""),
                cinfo.get("max_speakers"),
            )

            parsed_quots.append({
                "idx": idx,
                "testament": "OT" if book <= 39 else "NT",
                "book": book,
                "ch1": ch1,
                "v1": v1,
                "ch2": ch2,
                "v2": v2,
                "start_tid": start_tid,
                "end_tid": end_tid,
                "speaker_id": speaker_id,
                "speaker_label": final_label,
                "speaker_kind": spk_kind,
                "nesting": explicit_depth,
                "delivery": delivery,
                "ref_lbl": ref_lbl,
            })

    if parsed_quots:
        parsed_quots = _dedupe_and_merge_quotes(parsed_quots)
        _infer_nesting_levels(parsed_quots)
        sample_out = parsed_quots[0]
        print(
            f"  [SpeakerProjections] Exemplo gravado: ref={sample_out['ref_lbl']} • "
            f"falante={sample_out['speaker_label']!r} • tipo={sample_out['speaker_kind']} • "
            f"entrega={sample_out['delivery']!r} • nivel={sample_out['nesting']}"
        )

    quot_rows: List[Tuple] = [
        (
            q["testament"],
            q["book"],
            q["ch1"],
            q["v1"],
            q["ch2"],
            q["v2"],
            q["start_tid"],
            q["end_tid"],
            q["speaker_id"],
            q["speaker_label"],
            q["speaker_kind"],
            max(1, q["nesting"]),
            q["delivery"],
            q["ref_lbl"],
        )
        for q in parsed_quots
    ]

    # C. Fluxo palavra a palavra (`alignment-quotations-clear.tsv`)
    if alignment_tsv_path and alignment_tsv_path.is_file():
        depth_batch: List[Tuple[int, str]] = []
        fallback_spans: List[Tuple] = []
        cur_span: Optional[Dict[str, Any]] = None
        need_fallback_quotations = len(quot_rows) == 0

        with alignment_tsv_path.open("r", encoding="utf-8-sig", newline="") as fh:
            reader = csv.DictReader(fh, delimiter="\t")
            if reader.fieldnames:
                print(f"  [alignment-quotations] Cabeçalhos ({len(reader.fieldnames)}): {', '.join(reader.fieldnames[:14])}")
                cmap = _dict_ci_map({c: c for c in reader.fieldnames})
                col_clear_id = _pick_any(cmap, (
                    "clearid", "xml:id", "id", "tokenid", "wordid", "maculaid", "sourceid", "targetid"
                ))
                col_depth = _pick_any(cmap, ("depth", "quotedepth", "nestinglevel", "level", "quotelevel"))
                col_speaker = _pick_any(cmap, (
                    "speakerreferentlabelclear", "speakerfcbh", "speaker", "speakername",
                    "charactername", "characterid", "character", "who", "speakerid"
                ))
                if not col_speaker:
                    for nk, orig_col in cmap.items():
                        if ("speaker" in nk or "character" in nk) and "count" not in nk:
                            col_speaker = orig_col
                            break
                col_delivery = _pick_any(cmap, ("quotedelivery", "delivery", "quotetype", "type"))
                col_ref = _pick_any(cmap, ("usfm", "osis", "ref", "reference", "bcv", "verse", "startvs"))

                for row in reader:
                    tid = str(row.get(col_clear_id, "") or "").strip() if col_clear_id else ""
                    depth_s = str(row.get(col_depth, "") or "").strip() if col_depth else ""
                    depth = int(depth_s) if depth_s.isdigit() else 0

                    if tid and depth > 0:
                        for variant_id in _expand_token_id_variants(tid):
                            depth_batch.append((depth, variant_id))
                        if len(depth_batch) >= BATCH_SIZE:
                            cur = conn.executemany("UPDATE tokens SET quote_depth = ? WHERE id = ?", depth_batch)
                            stats["tokens_depth_updated"] += max(0, cur.rowcount)
                            depth_batch.clear()

                    if need_fallback_quotations and col_speaker:
                        raw_spk = str(row.get(col_speaker, "") or "").strip()
                        if raw_spk and not raw_spk.startswith("{") and raw_spk.lower() not in ("none", "null", "narrator", "narration", "na", "n/a", "-", "0"):
                            cinfo = char_meta.get(raw_spk.lower()) or {}
                            spk = cinfo.get("name") or raw_spk
                            ref_s = str(row.get(col_ref, "") or "").strip() if col_ref else ""
                            b, ch, v, _, _ = _parse_ref_span(tid or ref_s)
                            if b <= 0 and ref_s:
                                b, ch, v, _, _ = _parse_ref_span(ref_s)
                            if b > 0 and ch > 0 and v > 0:
                                lvl = max(1, depth)
                                delivery = str(row.get(col_delivery, "") or "").strip() if col_delivery else ""
                                contiguous = bool(
                                    cur_span
                                    and cur_span["book"] == b
                                    and cur_span["speaker"] == spk
                                    and cur_span["nesting"] == lvl
                                    and (
                                        (ch == cur_span["ch2"] and v <= cur_span["v2"] + 1)
                                        or (ch == cur_span["ch2"] + 1 and v == 1)
                                    )
                                )
                                if contiguous:
                                    cur_span["ch2"] = ch
                                    cur_span["v2"] = v
                                    cur_span["end_tid"] = tid
                                else:
                                    if cur_span:
                                        fallback_spans.append(_finalize_fallback_span(cur_span, char_meta))
                                    cur_span = {
                                        "book": b, "ch1": ch, "v1": v, "ch2": ch, "v2": v,
                                        "start_tid": tid, "end_tid": tid,
                                        "speaker": spk, "nesting": lvl, "delivery": delivery,
                                        "ref": ref_s or f"{b}:{ch}:{v}",
                                    }
                        elif cur_span:
                            fallback_spans.append(_finalize_fallback_span(cur_span, char_meta))
                            cur_span = None

        if depth_batch:
            cur = conn.executemany("UPDATE tokens SET quote_depth = ? WHERE id = ?", depth_batch)
            stats["tokens_depth_updated"] += max(0, cur.rowcount)
            depth_batch.clear()

        if cur_span:
            fallback_spans.append(_finalize_fallback_span(cur_span, char_meta))
        if need_fallback_quotations and fallback_spans:
            quot_rows.extend(fallback_spans)
        conn.commit()

    if quot_rows:
        conn.executemany(
            """
            INSERT INTO speaker_quotations (
              testament, book, chapter_start, verse_start, chapter_end, verse_end,
              start_token_id, end_token_id, speaker_id, speaker_label, speaker_kind,
              nesting_level, delivery_type, ref_label
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            quot_rows,
        )
        conn.commit()
        stats["quotations"] = len(quot_rows)
    else:
        print("  [AVISO] Nenhuma citação inserida em speaker_quotations — verifique os logs [SpeakerProjections] e [alignment-quotations] acima.")

    return stats


def _finalize_fallback_span(span: Dict[str, Any], char_meta: Dict[str, Dict[str, Any]]) -> Tuple:
    b = span["book"]
    spk_id = span["speaker"].split("|")[0].strip()
    cinfo = char_meta.get(spk_id.lower(), {})
    label = cinfo.get("name") or span["speaker"]
    kind = _classify_speaker_kind(label, cinfo.get("divinity", ""), cinfo.get("max_speakers"))
    return (
        "OT" if b <= 39 else "NT",
        b,
        span["ch1"],
        span["v1"],
        span["ch2"],
        span["v2"],
        span["start_tid"],
        span["end_tid"],
        spk_id,
        label,
        kind,
        span["nesting"],
        span["delivery"],
        span["ref"],
    )


# =============================================================================
# 3. ÁRVORES SINTÁTICAS LOWFAT (WLC / SBLGNT / NESTLE 1904 — MULTI-VERSÍCULO)
# =============================================================================

def _local_tag(tag: str) -> str:
    if not tag:
        return ""
    return tag.rsplit("}", 1)[-1].lower()


def _xml_id(elem: ET.Element) -> str:
    return (
        elem.attrib.get(XML_NS_ID)
        or elem.attrib.get("id")
        or elem.attrib.get("n")
        or ""
    ).strip()


def _compress_lowfat_node(elem: ET.Element) -> Tuple[Optional[Dict[str, Any]], int, int]:
    """
    Converte recursivamente um elemento `<wg>` ou `<w>` Lowfat em dicionário compacto:
    - Retorna (node_dict, max_depth, clause_count).
    """
    tag = _local_tag(elem.tag)

    if tag in ("w", "m"):
        surface = (elem.text or "").strip()
        if not surface:
            lemma = (elem.attrib.get("lemma") or "").strip()
            if lemma:
                surface = f"({lemma})"
        node: Dict[str, Any] = {"k": "w"}
        tid = _xml_id(elem)
        if tid:
            node["id"] = tid
        if surface:
            node["s"] = surface
        gloss = (elem.attrib.get("gloss") or elem.attrib.get("english") or "").strip()
        if gloss:
            node["g"] = gloss
        pos = (elem.attrib.get("class") or elem.attrib.get("pos") or "").strip()
        if pos:
            node["p"] = pos
        role = (elem.attrib.get("role") or "").strip()
        if role:
            node["r"] = role
        return node, 1, 0

    children_nodes: List[Dict[str, Any]] = []
    max_child_depth = 0
    total_clauses = 0

    for child in elem:
        ctag = _local_tag(child.tag)
        if ctag in ("milestone", "p", "pc"):
            continue
        cnode, cdepth, cclauses = _compress_lowfat_node(child)
        if cnode:
            children_nodes.append(cnode)
            if cdepth > max_child_depth:
                max_child_depth = cdepth
            total_clauses += cclauses

    if not children_nodes:
        return None, 0, 0

    cls = (elem.attrib.get("class") or elem.attrib.get("cat") or "").strip()
    role = (elem.attrib.get("role") or "").strip()
    rule = (elem.attrib.get("rule") or "").strip()
    ntype = (elem.attrib.get("type") or "").strip()

    is_clause = cls.lower() in ("cl", "clause", "s") or "cl" in rule.lower()
    if is_clause:
        total_clauses += 1

    if tag not in ("wg", "clause") and not cls and not role and len(children_nodes) == 1:
        return children_nodes[0], max_child_depth, total_clauses

    node_out: Dict[str, Any] = {"k": "wg", "ch": children_nodes}
    if cls:
        node_out["c"] = cls
    if role:
        node_out["r"] = role
    if ntype:
        node_out["t"] = ntype
    if rule:
        node_out["ru"] = rule

    return node_out, max_child_depth + 1, total_clauses


def _find_all_bcvs_in_sentence(sent_elem: ET.Element) -> List[Tuple[int, int, int]]:
    """
    Localiza TODOS os (book, chapter, verse) abrangidos por uma `<sentence>` Lowfat.
    Essencial para períodos contínuos multi-versículo (ex.: 1Tm 1:5–7, Ef 1:3–14, Rm 1:1–7).
    """
    found: Set[Tuple[int, int, int]] = set()

    for desc in sent_elem.iter():
        dtag = _local_tag(desc.tag)
        if dtag in ("w", "m"):
            tid = _xml_id(desc)
            ref = (desc.attrib.get("ref") or "").strip()
            b, ch, v, _ = parse_bcv_from_id_or_ref(tid, ref, 0)
            if 1 <= b <= 66 and ch >= 1 and v >= 1:
                found.add((b, ch, v))

    if not found:
        for attr in ("osisId", "ref", "id", XML_NS_ID):
            val = (sent_elem.attrib.get(attr) or "").strip()
            if val:
                b, ch, v, _ = parse_bcv_from_id_or_ref(val, val, 0)
                if 1 <= b <= 66 and ch >= 1 and v >= 1:
                    found.add((b, ch, v))
                    break

    return sorted(found)


def import_lowfat_trees(
    conn: sqlite3.Connection,
    lowfat_dir: Optional[Path],
    *,
    edition: str,
) -> Dict[str, int]:
    """Importa todos os arquivos XML Lowfat de um diretório para `syntax_trees` cobrindo 100% dos versículos."""
    stats = {"files": 0, "verses": 0, "multi_verse_sentences": 0, "skipped_sentences": 0}
    if not lowfat_dir or not lowfat_dir.is_dir():
        return stats

    xml_files = sorted(p for p in lowfat_dir.rglob("*.xml") if p.is_file())
    if not xml_files:
        return stats

    verse_buckets: Dict[Tuple[int, int, int], List[Tuple[Dict[str, Any], int, int]]] = defaultdict(list)

    for xml_path in xml_files:
        stats["files"] += 1
        try:
            for event, elem in ET.iterparse(str(xml_path), events=("end",)):
                if _local_tag(elem.tag) != "sentence":
                    continue
                bcvs = _find_all_bcvs_in_sentence(elem)
                if bcvs:
                    tree_obj, depth, clauses = _compress_lowfat_node(elem)
                    if tree_obj:
                        if len(bcvs) > 1:
                            stats["multi_verse_sentences"] += 1
                            tree_obj["span"] = [bcvs[0][1], bcvs[0][2], bcvs[-1][1], bcvs[-1][2]]
                        for bcv in bcvs:
                            verse_buckets[bcv].append((tree_obj, depth, max(1, clauses)))
                else:
                    stats["skipped_sentences"] += 1
                elem.clear()
        except ET.ParseError as exc:
            print(f"  [AVISO] Falha XML em {xml_path.name}: {exc}")

    rows: List[Tuple] = []
    for (b, ch, v), items in sorted(verse_buckets.items()):
        if len(items) == 1:
            root_tree, max_depth, total_clauses = items[0]
        else:
            root_tree = {"k": "v", "ch": [it[0] for it in items]}
            max_depth = max(it[1] for it in items)
            total_clauses = sum(it[2] for it in items)

        rows.append((
            edition,
            b,
            ch,
            v,
            json.dumps(root_tree, ensure_ascii=False, separators=(",", ":")),
            max_depth,
            total_clauses,
        ))
        if len(rows) >= BATCH_SIZE:
            conn.executemany(
                """
                INSERT OR REPLACE INTO syntax_trees (
                  edition, book, chapter, verse, tree_json, clause_depth, clause_count
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                rows,
            )
            stats["verses"] += len(rows)
            rows.clear()

    if rows:
        conn.executemany(
            """
            INSERT OR REPLACE INTO syntax_trees (
              edition, book, chapter, verse, tree_json, clause_depth, clause_count
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            rows,
        )
        stats["verses"] += len(rows)
        rows.clear()

    conn.commit()
    if stats["multi_verse_sentences"] > 0:
        print(f"  [{edition} Lowfat] {stats['multi_verse_sentences']:,} sentença(s) multi-versículo indexada(s) em todos os seus versículos.")
    return stats


# FIM parse_extras.py

#!/usr/bin/env python3
"""
Portão Executável Oficial de Módulos MySword — Go Bible
(`scripts/preflight_mysword_module.py`)

Valida em modo estritamente SOMENTE LEITURA qualquer módulo MySword:
  - Dicionário:  .dct.mybible
  - Comentário:  .cmt.mybible
  - Bíblia:      .bbl.mybible

Checagens executadas automaticamente (cobrindo os defeitos recorrentes):
  1. Nome do arquivo, sufixo de versão (_vX.Y), tamanho em bytes e SHA-256.
  2. Abertura SQLite read-only + PRAGMA integrity_check.
  3. Tabela Details (Title, Abbreviation, Version, Information) e ausência de CSS cru.
  4. Contagem real de registros contra --expected-count / --min-count, chaves vazias,
     chaves duplicadas/colisões, verbetes truncados e indícios de verbetes fundidos.
  5. Referências bíblicas residuais em inglês (Matt., Gen., 1 Cor., Rev., See also...),
     tags MySword/HTML quebradas (<RF>/<Rf>, <FI>/<Fi>, <TS>/<Ts>), Mojibake/OCR sujo
     e tags <img> inválidas ou omitidas.
  6. Geração opcional (--sample N) de amostra estratificada em texto puro para
     auditoria cruzada entre IAs SEM transferir arquivo binário (zero cartão).

Uso:
  python3 scripts/preflight_mysword_module.py Modulo_v1.0.dct.mybible --expected-count 622 --sample 10
"""

from __future__ import annotations

import argparse
import hashlib
import html
import json
import os
import random
import re
import sqlite3
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

RE_VERSION_IN_NAME = re.compile(r"_v\d+(?:\.\d+)+\.(?:dct|cmt|bbl)\.mybible$", re.IGNORECASE)
RE_RAW_CSS_IN_DESC = re.compile(
    r"(?:\bfont-family\s*:|\bbackground-color\s*:|\bmargin-(?:top|bottom|left|right)\s*:|"
    r"<style\b|\.[a-z0-9_-]+\s*\{[^}]*:[^}]*\})",
    re.IGNORECASE,
)
RE_HTML_TAG = re.compile(r"<[^>]+>")
RE_CONTROL_CHARS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")
RE_MOJIBAKE = re.compile(r"(?:\ufffd|Ã©|Ã£|Ã§|Ã¡|Ã³|Ãº|Ãª|Ã´|Ã¢|â€”|â€“|â€œ|â€\x9d|Â\s)")

# Abreviações bíblicas exclusivamente inglesas (que não coincidem com abreviações PT-BR como Gn, Ex, Sl, At, Ap)
RE_ENGLISH_BIBLE_REF = re.compile(
    r"\b(?:Gen|Exod|Deut|Josh|Judg|Ruth|1\s*Sam|2\s*Sam|1\s*Kgs|2\s*Kgs|1\s*Kings|2\s*Kings|"
    r"1\s*Chr|2\s*Chr|1\s*Chron|2\s*Chron|Ezra|Esth|Ps|Pss|Psalm|Psalms|Prov|Eccl|Eccles|"
    r"Song|Cant|Isa|Ezek|Hos|Obad|Mic|Zeph|Hag|Zech|Mal|Matt|Mark|Luke|John|Acts|"
    r"1\s*Cor|2\s*Cor|Eph|Phil|1\s*Thess|2\s*Thess|1\s*Tim|2\s*Tim|Titus|Phlm|Philem|"
    r"Heb|Jas|James|1\s*Pet|2\s*Pet|1\s*John|2\s*John|3\s*John|Jude|Rev)\.\s*\d{1,3}(?:[:.]\d{1,3})?"
)
RE_ENGLISH_XREF_PHRASE = re.compile(
    r"(?:^\s*See\s+[A-Z]|\bSee\s+also\b|\bSame\s+as\b|\bCf\.\s+vol\.|\bq\.v\.\b)",
    re.MULTILINE,
)
RE_PT_REDIRECT = re.compile(
    r"(?:^\s*(?:Veja|Ver|Vide|Cf\.|Mesmo\s+que|Igual\s+a)\b|href\s*=\s*['\"]#?d\b)",
    re.IGNORECASE,
)
# Indício de dois verbetes colados no mesmo campo Data (linha isolada em CAIXA ALTA seguida de definição longa)
RE_MERGED_HEADWORD = re.compile(
    r"(?:<br\s*/?>|\n|</p>)\s*(?:<b>|<strong>)?([A-ZÁÀÂÃÉÊÍÓÔÕÚÇ][A-ZÁÀÂÃÉÊÍÓÔÕÚÇ0-9\s,'-]{3,42})(?:</b>|</strong>)?\s*[.—:-]\s+[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ]"
)
RE_IMG_TAG = re.compile(r"<img\b([^>]*)>", re.IGNORECASE)
RE_IMG_SRC = re.compile(r"\bsrc\s*=\s*(?:'([^']*)'|\"([^\"]*)\"|([^\s>]+))", re.IGNORECASE)

# Regras 78-80 (R66): títulos fragmento/subseção numerada e parágrafos só com número/pontuação
RE_FRAGMENT_TITLE = re.compile(r"^(?:\.{2,}|…|[-–—,:;)\]])")
RE_NUMERIC_SUBSECTION_TITLE = re.compile(
    r"^(?:\d{1,4}[.)]?|[IVXLCDM]{1,5}\.|[a-z]\))\s*$"
)
RE_PARAGRAPH_SPLIT = re.compile(r"(?:</p\s*>|<br\s*/?>|\r?\n)+", re.IGNORECASE)
RE_NUMERIC_ONLY_PARAGRAPH = re.compile(r"^[\d\s.,;:()\[\]\-–—/]+$")



def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while True:
            chunk = f.read(1024 * 1024)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def quote_ident(name: str) -> str:
    return '"' + str(name).replace('"', '""') + '"'


def strip_plain(raw: Any) -> str:
    if raw is None:
        return ""
    txt = str(raw)
    txt = RE_HTML_TAG.sub(" ", txt)
    txt = html.unescape(txt)
    return re.sub(r"\s+", " ", txt).strip()


def detect_module_kind(path: Path) -> str:
    low = path.name.lower()
    if low.endswith(".dct.mybible"):
        return "dct"
    if low.endswith(".cmt.mybible"):
        return "cmt"
    if low.endswith(".bbl.mybible"):
        return "bbl"
    return ""


def open_ro_sqlite(path: Path) -> sqlite3.Connection:
    uri = f"file:{os.path.abspath(path)}?mode=ro"
    conn = sqlite3.connect(uri, uri=True)
    conn.row_factory = sqlite3.Row
    return conn


def list_tables(conn: sqlite3.Connection) -> List[str]:
    rows = conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
    return [str(r[0]) for r in rows if r[0]]


def table_columns(conn: sqlite3.Connection, table: str) -> List[str]:
    rows = conn.execute(f"PRAGMA table_info({quote_ident(table)})").fetchall()
    return [str(r["name"]) for r in rows if r["name"]]


def pick_col(cols: Sequence[str], candidates: Sequence[str], fallback_idx: Optional[int] = None) -> str:
    low_map = {c.lower(): c for c in cols}
    for cand in candidates:
        if cand.lower() in low_map:
            return low_map[cand.lower()]
    if fallback_idx is not None and 0 <= fallback_idx < len(cols):
        return cols[fallback_idx]
    return ""


def audit_details(conn: sqlite3.Connection, tables: Sequence[str], blockers: List[str], warnings: List[str]) -> Dict[str, str]:
    details_table = next((t for t in tables if t.lower() in ("details", "info")), "")
    if not details_table:
        blockers.append("Tabela Details ausente no módulo.")
        return {}

    cols = table_columns(conn, details_table)
    row = conn.execute(f"SELECT * FROM {quote_ident(details_table)} LIMIT 1").fetchone()
    if not row:
        blockers.append(f"Tabela {details_table} está vazia (sem metadados do módulo).")
        return {}

    row_dict = {k.lower(): ("" if row[k] is None else str(row[k]).strip()) for k in cols}
    title = row_dict.get("title", "")
    abbr = row_dict.get("abbreviation", "")
    version = row_dict.get("version", "")
    desc = row_dict.get("information", "") or row_dict.get("description", "") or row_dict.get("comments", "")

    if not title:
        blockers.append("Details.Title vazio.")
    if not abbr:
        blockers.append("Details.Abbreviation vazio.")
    if not version:
        warnings.append("Details.Version vazio (recomendado definir versão explícita, ex.: 1.0).")
    if desc and RE_RAW_CSS_IN_DESC.search(desc):
        blockers.append("Details.Information/Description contém CSS cru (viola regra de descrição limpa em Configurações → Módulos).")

    return {
        "title": title,
        "abbreviation": abbr,
        "version": version,
        "descriptionLength": str(len(desc)),
    }


def check_tag_balance(raw: str) -> Optional[str]:
    for open_tag, close_tag, label in (
        (r"<RF(?:\s+[^>]*)?>", r"</?Rf>", "RF/Rf"),
        (r"<FI>", r"</?(?:Fi|FI)>", "FI/Fi"),
        (r"<TS\d?>", r"</?(?:Ts\d?|TS\d?)>", "TS/Ts"),
    ):
        opens = len(re.findall(open_tag, raw))
        closes = len(re.findall(close_tag, raw))
        if opens != closes:
            return f"desbalanceamento <{label}> ({opens} abertura(s) vs {closes} fechamento(s))"
    return None


def audit_text_payloads(
    records: Sequence[Tuple[str, str]],
    *,
    is_dictionary: bool,
    max_en_ref_ratio: float,
    expect_images: bool,
    blockers: List[str],
    warnings: List[str],
) -> Dict[str, Any]:
    empty_keys: List[str] = []
    short_stubs: List[str] = []
    mojibake_keys: List[str] = []
    control_char_keys: List[str] = []
    tag_issue_keys: List[str] = []
    en_ref_hits: List[str] = []
    en_phrase_hits: List[str] = []
    merged_suspects: List[str] = []
    bad_img_keys: List[str] = []
    numeric_only_para_hits: List[str] = []
    total_images = 0

    for key, raw_body in records:
        body = "" if raw_body is None else str(raw_body)
        plain = strip_plain(body)

        if not plain:
            empty_keys.append(key)
            continue

        if is_dictionary and len(plain) < 12 and not RE_PT_REDIRECT.search(body):
            short_stubs.append(f"{key} ({len(plain)} chars: {plain!r})")

        if is_dictionary:
            for chunk in RE_PARAGRAPH_SPLIT.split(body):
                p_txt = strip_plain(chunk)
                if p_txt and RE_NUMERIC_ONLY_PARAGRAPH.match(p_txt):
                    numeric_only_para_hits.append(f"{key} ({p_txt!r})")
                    break

        if RE_CONTROL_CHARS.search(body):
            control_char_keys.append(key)

        if RE_MOJIBAKE.search(body):
            mojibake_keys.append(key)

        tb = check_tag_balance(body)
        if tb:
            tag_issue_keys.append(f"{key}: {tb}")

        m_en = RE_ENGLISH_BIBLE_REF.search(plain)
        if m_en:
            en_ref_hits.append(f"{key} -> {m_en.group(0)}")

        m_ph = RE_ENGLISH_XREF_PHRASE.search(plain)
        if m_ph:
            en_phrase_hits.append(f"{key} -> {m_ph.group(0).strip()}")

        if is_dictionary and len(plain) > 600:
            m_merge = RE_MERGED_HEADWORD.search(body)
            if m_merge:
                cand = m_merge.group(1).strip()
                if cand.lower() != key.strip().lower() and len(cand.split()) <= 5:
                    merged_suspects.append(f"{key} (possível sub-verbete colado: {cand})")

        for img_m in RE_IMG_TAG.finditer(body):
            total_images += 1
            attrs = img_m.group(1) or ""
            src_m = RE_IMG_SRC.search(attrs)
            src_val = (src_m.group(1) or src_m.group(2) or src_m.group(3) or "").strip() if src_m else ""
            if not src_val or src_val.lower().startswith(("file://", "c:\\", "d:\\", "http://", "https://")):
                bad_img_keys.append(f"{key} (src={src_val!r})")

    total = max(1, len(records))
    en_ratio = len(en_ref_hits) / total

    if empty_keys:
        blockers.append(f"{len(empty_keys)} registro(s) com conteúdo vazio (ex.: {', '.join(empty_keys[:5])}).")
    if control_char_keys:
        blockers.append(f"{len(control_char_keys)} registro(s) com caracteres de controle inválidos (ex.: {', '.join(control_char_keys[:5])}).")
    if mojibake_keys:
        blockers.append(f"{len(mojibake_keys)} registro(s) com Mojibake/codificação corrompida (ex.: {', '.join(mojibake_keys[:5])}).")
    if tag_issue_keys:
        blockers.append(f"{len(tag_issue_keys)} registro(s) com tags MySword desbalanceadas (ex.: {'; '.join(tag_issue_keys[:4])}).")
    if bad_img_keys:
        blockers.append(f"{len(bad_img_keys)} tag(s) <img> com src inválido/externo/vazio (ex.: {', '.join(bad_img_keys[:4])}).")
    if expect_images and total_images == 0:
        blockers.append("Fonte exige imagens (--expect-images), mas 0 tags <img> foram encontradas no módulo.")

    if en_phrase_hits:
        blockers.append(f"{len(en_phrase_hits)} remissão(ões) em inglês não traduzida(s) (ex.: {', '.join(en_phrase_hits[:5])}).")
    if en_ref_hits:
        if en_ratio > max_en_ref_ratio:
            blockers.append(
                f"{len(en_ref_hits)} registro(s) ({en_ratio:.1%}) com abreviações bíblicas em inglês "
                f"acima do teto ({max_en_ref_ratio:.1%}) — ex.: {', '.join(en_ref_hits[:5])}."
            )
        else:
            warnings.append(
                f"{len(en_ref_hits)} ocorrência(s) residual(is) de abreviação em inglês ({en_ratio:.2%}, dentro de bibliografia/resíduo) — "
                f"ex.: {', '.join(en_ref_hits[:4])}."
            )

    if numeric_only_para_hits:
        blockers.append(
            f"{len(numeric_only_para_hits)} verbete(s) com parágrafo composto só por número/pontuação (Regra 80 — ex.: "
            f"{', '.join(numeric_only_para_hits[:5])})."
        )
    if short_stubs:
        warnings.append(f"{len(short_stubs)} verbete(s) muito curto(s) sem remissão explícita (ex.: {', '.join(short_stubs[:4])}).")
    if merged_suspects:
        warnings.append(f"{len(merged_suspects)} verbete(s) longo(s) com candidato a cabeçalho interno/fusão para conferência (ex.: {', '.join(merged_suspects[:4])}).")

    return {
        "emptyCount": len(empty_keys),
        "shortStubsCount": len(short_stubs),
        "numericOnlyParagraphsCount": len(numeric_only_para_hits),
        "mojibakeCount": len(mojibake_keys),
        "controlCharCount": len(control_char_keys),
        "unbalancedTagCount": len(tag_issue_keys),
        "englishRefCount": len(en_ref_hits),
        "englishPhraseCount": len(en_phrase_hits),
        "mergedSuspectCount": len(merged_suspects),
        "imagesCount": total_images,
        "badImagesCount": len(bad_img_keys),
    }


def build_stratified_sample(records: Sequence[Tuple[str, str]], sample_size: int) -> List[Dict[str, Any]]:
    if sample_size <= 0 or not records:
        return []
    n = len(records)
    chosen_indices: List[int] = []

    def add_idx(idx: int) -> None:
        if 0 <= idx < n and idx not in chosen_indices:
            chosen_indices.append(idx)

    # Primeiro, meio, último
    add_idx(0)
    add_idx(n // 2)
    add_idx(n - 1)

    # Mais curto não-vazio e mais longo
    lengths = [(len(strip_plain(body)), i) for i, (_, body) in enumerate(records)]
    non_empty = [pair for pair in lengths if pair[0] > 0]
    if non_empty:
        add_idx(min(non_empty)[1])
        add_idx(max(non_empty)[1])

    # Restante pseudo-aleatório determinístico (semente fixa pelo tamanho)
    rng = random.Random(n * 7919 + sample_size)
    pool = [i for i in range(n) if i not in chosen_indices]
    rng.shuffle(pool)
    for idx in pool:
        if len(chosen_indices) >= sample_size:
            break
        add_idx(idx)

    chosen_indices.sort()
    out: List[Dict[str, Any]] = []
    for idx in chosen_indices[:sample_size]:
        key, body = records[idx]
        plain = strip_plain(body)
        snippet = plain if len(plain) <= 320 else (plain[:317] + "...")
        out.append({
            "index": idx + 1,
            "key": key,
            "chars": len(plain),
            "preview": snippet,
        })
    return out


def audit_dictionary(
    conn: sqlite3.Connection,
    tables: Sequence[str],
    args: argparse.Namespace,
    blockers: List[str],
    warnings: List[str],
) -> Tuple[Dict[str, Any], List[Tuple[str, str]]]:
    pref = ("dictionary", "dict", "entries", "topics", "lexicon")
    low_map = {t.lower(): t for t in tables}
    table = next((low_map[p] for p in pref if p in low_map), "")
    if not table:
        table = next(
            (t for t in tables if not re.match(r"^(?:details|info|data|verse|sqlite_|android_metadata)", t, re.I)),
            "",
        )
    if not table:
        blockers.append("Tabela principal de dicionário não encontrada.")
        return {}, []

    cols = table_columns(conn, table)
    word_col = pick_col(cols, ("word", "topic", "key", "term", "entry", "strong", "subject"), 0)
    data_col = pick_col(cols, ("data", "definition", "content", "text", "body", "meaning"), 1)
    if not word_col or not data_col:
        blockers.append(f"Colunas Word/Data não identificadas na tabela {table} ({cols}).")
        return {}, []

    rows = conn.execute(
        f"SELECT {quote_ident(word_col)} AS w, {quote_ident(data_col)} AS d FROM {quote_ident(table)}"
    ).fetchall()

    total_rows = len(rows)
    blank_word_rows = 0
    norm_seen: Dict[str, str] = {}
    duplicates: List[str] = []
    fragment_titles: List[str] = []
    records: List[Tuple[str, str]] = []

    for idx, r in enumerate(rows):
        w = "" if r["w"] is None else str(r["w"]).strip()
        d = "" if r["d"] is None else str(r["d"])
        if not w:
            blank_word_rows += 1
            continue
        if RE_FRAGMENT_TITLE.match(w) or RE_NUMERIC_SUBSECTION_TITLE.match(w):
            fragment_titles.append(repr(w))
        norm_w = re.sub(r"\s+", " ", w).casefold()
        if norm_w in norm_seen:
            duplicates.append(f"{w!r} (colide com {norm_seen[norm_w]!r})")
        else:
            norm_seen[norm_w] = w
        records.append((w, d))

    if blank_word_rows > 0:
        blockers.append(f"{blank_word_rows} linha(s) com título do verbete ({word_col}) vazio/nulo.")
    if fragment_titles:
        blockers.append(
            f"{len(fragment_titles)} título(s) fragmento ou subseção numerada na abertura (Regra 78/80 — ex.: "
            f"{', '.join(fragment_titles[:8])})."
        )
    if duplicates:
        blockers.append(f"{len(duplicates)} título(s) duplicado(s) em {table}.{word_col} (ex.: {', '.join(duplicates[:5])}).")

    opening_rows = conn.execute(
        f"SELECT {quote_ident(word_col)} AS w FROM {quote_ident(table)} "
        f"WHERE {quote_ident(word_col)} IS NOT NULL AND TRIM({quote_ident(word_col)}) <> '' "
        f"ORDER BY {quote_ident(word_col)} COLLATE NOCASE ASC LIMIT 10"
    ).fetchall()
    app_opening_top10 = [str(r["w"]).strip() for r in opening_rows]

    valid_entries = len(records)
    if valid_entries == 0:
        blockers.append("Dicionário não possui nenhum verbete válido.")

    if args.expected_count is not None and valid_entries != args.expected_count:
        allowed_conditioned = args.expected_count + (args.conditioned_count or 0)
        if args.conditioned_count and valid_entries == allowed_conditioned:
            warnings.append(
                f"Contagem final ({valid_entries}) corresponde exatamente a base ({args.expected_count}) + "
                f"condicionados ({args.conditioned_count}). Declarar soma real no anúncio/Details."
            )
        else:
            blockers.append(
                f"Contagem de verbetes divergente: esperado {args.expected_count}"
                + (f" (ou {allowed_conditioned} com condicionados)" if args.conditioned_count else "")
                + f", encontrado {valid_entries}."
            )

    if args.min_count is not None and valid_entries < args.min_count:
        blockers.append(f"Contagem de verbetes ({valid_entries}) abaixo do mínimo exigido ({args.min_count}).")

    text_stats = audit_text_payloads(
        records,
        is_dictionary=True,
        max_en_ref_ratio=args.max_en_ref_ratio,
        expect_images=args.expect_images,
        blockers=blockers,
        warnings=warnings,
    )
    stats = {
        "table": table,
        "wordColumn": word_col,
        "dataColumn": data_col,
        "totalRows": total_rows,
        "validEntries": valid_entries,
        "distinctNormalizedKeys": len(norm_seen),
        "duplicateKeysCount": len(duplicates),
        "fragmentTitlesCount": len(fragment_titles),
        "appOpeningTop10": app_opening_top10,
        **text_stats,
    }
    return stats, records


def audit_commentary(
    conn: sqlite3.Connection,
    tables: Sequence[str],
    args: argparse.Namespace,
    blockers: List[str],
    warnings: List[str],
) -> Tuple[Dict[str, Any], List[Tuple[str, str]]]:
    low_map = {t.lower(): t for t in tables}
    table = next((low_map[p] for p in ("commentary", "comments", "entries") if p in low_map), "")
    if not table:
        blockers.append("Tabela Commentary não encontrada no módulo.")
        return {}, []

    cols = table_columns(conn, table)
    book_col = pick_col(cols, ("book", "book_number"))
    chap_col = pick_col(cols, ("chapter", "chapter_number", "fromchapter"))
    fv_col = pick_col(cols, ("fromverse", "verse", "verse_start"))
    tv_col = pick_col(cols, ("toverse", "verse_end"))
    data_col = pick_col(cols, ("data", "comments", "text", "content"))

    if not (book_col and chap_col and data_col):
        blockers.append(f"Colunas obrigatórias (Book/Chapter/Data) ausentes em {table}: {cols}.")
        return {}, []

    sel_fv = f"{quote_ident(fv_col)} AS fv" if fv_col else "0 AS fv"
    sel_tv = f"{quote_ident(tv_col)} AS tv" if tv_col else "0 AS tv"
    rows = conn.execute(
        f"SELECT {quote_ident(book_col)} AS b, {quote_ident(chap_col)} AS c, {sel_fv}, {sel_tv}, "
        f"{quote_ident(data_col)} AS d FROM {quote_ident(table)}"
    ).fetchall()

    books_set = set()
    bad_coords = 0
    records: List[Tuple[str, str]] = []
    for r in rows:
        b = int(r["b"] or 0)
        c = int(r["c"] or 0)
        fv = int(r["fv"] or 0)
        tv = int(r["tv"] or 0)
        if b < 1 or b > 73 or c < 0:
            bad_coords += 1
            continue
        books_set.add(b)
        key = f"B{b:02d} {c}:{fv}-{tv}" if tv and tv != fv else f"B{b:02d} {c}:{fv}"
        records.append((key, "" if r["d"] is None else str(r["d"])))

    if bad_coords:
        blockers.append(f"{bad_coords} registro(s) com coordenadas inválidas de livro/capítulo em {table}.")
    if not records:
        blockers.append("Comentário não possui nenhuma entrada válida.")
    if args.expected_count is not None and len(records) != args.expected_count:
        blockers.append(f"Contagem de comentários divergente: esperado {args.expected_count}, encontrado {len(records)}.")
    if args.min_count is not None and len(records) < args.min_count:
        blockers.append(f"Contagem de comentários ({len(records)}) abaixo do mínimo ({args.min_count}).")

    text_stats = audit_text_payloads(
        records,
        is_dictionary=False,
        max_en_ref_ratio=args.max_en_ref_ratio,
        expect_images=args.expect_images,
        blockers=blockers,
        warnings=warnings,
    )
    return {
        "table": table,
        "totalEntries": len(records),
        "booksCovered": len(books_set),
        **text_stats,
    }, records


def audit_bible(
    conn: sqlite3.Connection,
    tables: Sequence[str],
    args: argparse.Namespace,
    blockers: List[str],
    warnings: List[str],
) -> Tuple[Dict[str, Any], List[Tuple[str, str]]]:
    low_map = {t.lower(): t for t in tables}
    table = next((low_map[p] for p in ("bible", "verses", "scripture") if p in low_map), "")
    if not table:
        blockers.append("Tabela Bible não encontrada no módulo.")
        return {}, []

    cols = table_columns(conn, table)
    b_col = pick_col(cols, ("book",))
    c_col = pick_col(cols, ("chapter",))
    v_col = pick_col(cols, ("verse",))
    s_col = pick_col(cols, ("scripture", "text", "data"))
    if not (b_col and c_col and v_col and s_col):
        blockers.append(f"Colunas Book/Chapter/Verse/Scripture ausentes em {table}: {cols}.")
        return {}, []

    rows = conn.execute(
        f"SELECT {quote_ident(b_col)} AS b, {quote_ident(c_col)} AS c, {quote_ident(v_col)} AS v, "
        f"{quote_ident(s_col)} AS s FROM {quote_ident(table)}"
    ).fetchall()

    books_set = set()
    empty_verses = 0
    non_empty_records: List[Tuple[str, str]] = []
    for r in rows:
        b = int(r["b"] or 0)
        c = int(r["c"] or 0)
        v = int(r["v"] or 0)
        txt = "" if r["s"] is None else str(r["s"])
        if 1 <= b <= 73:
            books_set.add(b)
        key = f"B{b:02d} {c}:{v}"
        if not strip_plain(txt):
            empty_verses += 1
        else:
            non_empty_records.append((key, txt))

    if not non_empty_records:
        blockers.append("Bíblia não contém versículos com texto.")
    if empty_verses > args.allow_empty_verses:
        blockers.append(
            f"{empty_verses} versículo(s) sem texto (acima do resíduo declarado --allow-empty-verses={args.allow_empty_verses})."
        )
    elif empty_verses > 0:
        warnings.append(f"Resíduo declarado confirmado: {empty_verses} versículo(s) sem texto na fonte.")

    text_stats = audit_text_payloads(
        non_empty_records,
        is_dictionary=False,
        max_en_ref_ratio=args.max_en_ref_ratio,
        expect_images=args.expect_images,
        blockers=blockers,
        warnings=warnings,
    )
    return {
        "table": table,
        "totalRows": len(rows),
        "nonEmptyVerses": len(non_empty_records),
        "emptyVerses": empty_verses,
        "booksCovered": len(books_set),
        **text_stats,
    }, non_empty_records


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Portão Executável Oficial de Módulos MySword — Go Bible")
    parser.add_argument("module_path", help="Caminho do arquivo .dct.mybible, .cmt.mybible ou .bbl.mybible")
    parser.add_argument("--expected-count", type=int, default=None, help="Contagem exata esperada de entradas válidas")
    parser.add_argument("--conditioned-count", type=int, default=0, help="Entradas condicionadas adicionais permitidas (ex.: +76)")
    parser.add_argument("--min-count", type=int, default=None, help="Contagem mínima exigida de entradas válidas")
    parser.add_argument("--allow-empty-verses", type=int, default=0, help="Versículos vazios permitidos como resíduo declarado (Bíblias)")
    parser.add_argument("--max-en-ref-ratio", type=float, default=0.015, help="Teto de proporção de abreviações bíblicas em inglês (padrão 1.5%%)")
    parser.add_argument("--expect-images", action="store_true", help="Exige presença de tags <img> válidas quando a fonte possui imagens")
    parser.add_argument("--sample", type=int, default=0, help="Extrai N entradas estratificadas em texto puro para auditoria cruzada sem anexo")
    parser.add_argument("--json-out", default="", help="Salva o relatório completo em JSON neste caminho")
    args = parser.parse_args(argv)

    path = Path(args.module_path)
    blockers: List[str] = []
    warnings: List[str] = []

    if not path.exists() or not path.is_file():
        print(f"PORTAO: REPROVADO — Arquivo não encontrado: {path}", file=sys.stderr)
        return 2

    kind = detect_module_kind(path)
    if not kind:
        blockers.append(f"Extensão inválida em '{path.name}' (esperado .dct.mybible, .cmt.mybible ou .bbl.mybible).")

    if not RE_VERSION_IN_NAME.search(path.name):
        warnings.append(f"Nome do arquivo '{path.name}' não traz sufixo explícito '_vX.Y' antes da extensão.")

    size_bytes = path.stat().st_size
    digest = sha256_file(path)
    details_meta: Dict[str, str] = {}
    content_stats: Dict[str, Any] = {}
    sample_items: List[Dict[str, Any]] = []

    try:
        conn = open_ro_sqlite(path)
    except Exception as exc:
        print(f"PORTAO: REPROVADO — Falha ao abrir SQLite somente leitura: {exc}", file=sys.stderr)
        return 2

    try:
        integ = conn.execute("PRAGMA integrity_check").fetchone()
        integ_val = str(integ[0]) if integ else "erro"
        if integ_val.lower() != "ok":
            blockers.append(f"PRAGMA integrity_check falhou: {integ_val}")

        tables = list_tables(conn)
        details_meta = audit_details(conn, tables, blockers, warnings)

        records: List[Tuple[str, str]] = []
        if kind == "dct":
            content_stats, records = audit_dictionary(conn, tables, args, blockers, warnings)
        elif kind == "cmt":
            content_stats, records = audit_commentary(conn, tables, args, blockers, warnings)
        elif kind == "bbl":
            content_stats, records = audit_bible(conn, tables, args, blockers, warnings)

        if args.sample > 0 and records:
            sample_items = build_stratified_sample(records, args.sample)
    finally:
        conn.close()

    passed = len(blockers) == 0
    status_str = "VERDE (APROVADO PARA PUBLICACAO)" if passed else f"REPROVADO ({len(blockers)} BLOQUEADOR(ES))"

    report = {
        "passed": passed,
        "status": status_str,
        "file": path.name,
        "kind": kind,
        "sizeBytes": size_bytes,
        "sha256": digest,
        "details": details_meta,
        "stats": content_stats,
        "blockers": blockers,
        "warnings": warnings,
        "sample": sample_items,
    }

    if args.json_out:
        Path(args.json_out).write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")

    # Certificado compacto em texto puro (pronto para colar na conversa / boletim sem anexo)
    print("=== CERTIFICADO DE PORTAO MYSWORD (GO BIBLE) ===")
    print(f"PORTAO: {status_str}")
    print(f"ARQUIVO: {path.name} | BYTES: {size_bytes} | SHA256: {digest}")
    if details_meta:
        print(
            f"DETAILS: Title={details_meta.get('title')!r} | Abbr={details_meta.get('abbreviation')!r} "
            f"| Version={details_meta.get('version')!r}"
        )
    if content_stats:
        summary_pairs = [f"{k}={v}" for k, v in content_stats.items() if k != "appOpeningTop10"]
        print("CONTAGENS: " + " | ".join(summary_pairs))
        opening_top10 = content_stats.get("appOpeningTop10")
        if opening_top10:
            print("ABERTURA NO APP (10 primeiros — Regra 78): " + " | ".join(opening_top10))
    if blockers:
        print("BLOQUEADORES:")
        for i, b in enumerate(blockers, 1):
            print(f"  [B{i}] {b}")
    if warnings:
        print("AVISOS / RESIDUO DECLARADO:")
        for i, w in enumerate(warnings, 1):
            print(f"  [W{i}] {w}")
    if sample_items:
        print(f"AMOSTRA ESTRATIFICADA ({len(sample_items)} itens — auditoria cruzada sem binário):")
        for item in sample_items:
            print(f"  #{item['index']} [{item['key']}] ({item['chars']} chars): {item['preview']}")
    print("================================================")

    return 0 if passed else 1


if __name__ == "__main__":
    sys.exit(main())

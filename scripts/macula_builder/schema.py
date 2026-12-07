"""
Esquema SQLite, índices B-Tree, decodificadores de referência bíblica (66 livros)
e localizador automático de arquivos para o compilador `macula_bible.db`.
Compatível com a validação nativa de `BibleCorePlugin.java` e `DownloadInboxOrganizer.java`.
"""

from __future__ import annotations

import re
import sqlite3
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Sequence, Tuple

SCHEMA_VERSION = "1.0.0"

# Mapeamento completo dos 66 livros (USFM, OSIS e abreviações comuns em bases Clear-Bible)
BOOK_CODE_TO_ID: Dict[str, int] = {
    # Antigo Testamento (1..39)
    "GEN": 1, "GN": 1,
    "EXO": 2, "EXOD": 2, "EX": 2,
    "LEV": 3, "LV": 3,
    "NUM": 4, "NM": 4,
    "DEU": 5, "DEUT": 5, "DT": 5,
    "JOS": 6, "JOSH": 6, "JS": 6,
    "JDG": 7, "JUDG": 7, "JG": 7,
    "RUT": 8, "RUTH": 8, "RT": 8,
    "1SA": 9, "1SAM": 9, "1SM": 9,
    "2SA": 10, "2SAM": 10, "2SM": 10,
    "1KI": 11, "1KGS": 11, "1KG": 11, "1RS": 11,
    "2KI": 12, "2KGS": 12, "2KG": 12, "2RS": 12,
    "1CH": 13, "1CHR": 13, "1CR": 13,
    "2CH": 14, "2CHR": 14, "2CR": 14,
    "EZR": 15, "EZRA": 15, "ED": 15,
    "NEH": 16, "NE": 16,
    "EST": 17, "ESTH": 17, "ET": 17,
    "JOB": 18, "JB": 18,
    "PSA": 19, "PS": 19, "PSM": 19, "SL": 19,
    "PRO": 20, "PROV": 20, "PR": 20, "PV": 20,
    "ECC": 21, "ECCL": 21, "QOH": 21, "EC": 21,
    "SNG": 22, "SON": 22, "SONG": 22, "SOL": 22, "SOS": 22, "CANT": 22, "CT": 22,
    "ISA": 23, "IS": 23,
    "JER": 24, "JR": 24,
    "LAM": 25, "LM": 25,
    "EZK": 26, "EZE": 26, "EZEK": 26, "EZ": 26,
    "DAN": 27, "DN": 27,
    "HOS": 28, "OS": 28,
    "JOL": 29, "JOEL": 29, "JL": 29,
    "AMO": 30, "AMOS": 30, "AM": 30,
    "OBA": 31, "OBAD": 31, "OB": 31,
    "JON": 32, "JNH": 32, "JN": 32,
    "MIC": 33, "MQ": 33,
    "NAM": 34, "NAH": 34, "NA": 34,
    "HAB": 35, "HC": 35,
    "ZEP": 36, "ZEPH": 36, "SF": 36,
    "HAG": 37, "AG": 37,
    "ZEC": 38, "ZECH": 38, "ZC": 38,
    "MAL": 39, "ML": 39,
    # Novo Testamento (40..66)
    "MAT": 40, "MATT": 40, "MT": 40,
    "MRK": 41, "MAR": 41, "MARK": 41, "MK": 41, "MC": 41,
    "LUK": 42, "LUKE": 42, "LK": 42, "LC": 42,
    "JHN": 43, "JOH": 43, "JOHN": 43, "JO": 43,
    "ACT": 44, "ACTS": 44, "AT": 44,
    "ROM": 45, "RM": 45,
    "1CO": 46, "1COR": 46,
    "2CO": 47, "2COR": 47,
    "GAL": 48, "GL": 48,
    "EPH": 49, "EF": 49,
    "PHP": 50, "PHIL": 50, "FP": 50,
    "COL": 51, "CL": 51,
    "1TH": 52, "1THESS": 52, "1TS": 52,
    "2TH": 53, "2THESS": 53, "2TS": 53,
    "1TI": 54, "1TIM": 54, "1TM": 54,
    "2TI": 55, "2TIM": 55, "2TM": 55,
    "TIT": 56, "TT": 56,
    "PHM": 57, "PHLM": 57, "PHILEM": 57, "FM": 57,
    "HEB": 58, "HB": 58,
    "JAS": 59, "JAM": 59, "JME": 59, "TG": 59,
    "1PE": 60, "1PET": 60, "1PT": 60,
    "2PE": 61, "2PET": 61, "2PT": 61,
    "1JN": 62, "1JO": 62, "1JOHN": 62,
    "2JN": 63, "2JO": 63, "2JOHN": 63,
    "3JN": 64, "3JO": 64, "3JOHN": 64,
    "JUD": 65, "JUDE": 65, "JDE": 65, "JD": 65,
    "REV": 66, "AP": 66, "APC": 66,
}

# Padrão MACULA xml:id: o010010010011 (AT) ou n40001001001 (NT) ou 40001001001
RE_MACULA_ID = re.compile(r"^[onON]?(\d{2})(\d{3})(\d{3})(\d{3})(\d?)$")

# Padrão de referência textual: "GEN 1:1!1", "MAT 5:3", "1CO 13:4-7", "JHN.3.16"
RE_TEXT_REF = re.compile(
    r"^\s*([1-3]?\s*[A-Za-z]{2,7})[\s.:]+(\d{1,3})[\s.:]+(\d{1,3})(?:[!.\-:](\d{1,3}))?"
)

# Padrão compacto numérico BBCCCVVV (8 dígitos) ou BBCCCVVVWWW (11 dígitos)
RE_NUMERIC_BCV = re.compile(r"^[onON]?(\d{2})(\d{3})(\d{3})")


def resolve_book_id(raw: str) -> int:
    """Converte código de livro (USFM/OSIS/número) para inteiro canônico 1..66."""
    if not raw:
        return 0
    clean = re.sub(r"[^A-Za-z0-9]", "", str(raw).strip()).upper()
    if not clean:
        return 0
    if clean.isdigit():
        num = int(clean)
        return num if 1 <= num <= 66 else 0
    return BOOK_CODE_TO_ID.get(clean, 0)


def parse_bcv_from_id_or_ref(
    token_id: str = "",
    ref: str = "",
    fallback_pos: int = 0,
) -> Tuple[int, int, int, int]:
    """
    Extrai (book, chapter, verse, pos_idx) de um `xml:id` MACULA ou de uma referência `ref`.
    Retorna (0, 0, 0, fallback_pos) caso não consiga decodificar.
    """
    if token_id:
        m = RE_MACULA_ID.match(token_id.strip())
        if m:
            b = int(m.group(1))
            c = int(m.group(2))
            v = int(m.group(3))
            w = int(m.group(4))
            sub = int(m.group(5)) if m.group(5) else 0
            pos_idx = (w * 10 + sub) if sub else w
            if 1 <= b <= 66 and c >= 1 and v >= 1:
                return b, c, v, (pos_idx if pos_idx > 0 else fallback_pos)

    if ref:
        m_ref = RE_TEXT_REF.match(ref.strip())
        if m_ref:
            b = resolve_book_id(m_ref.group(1))
            c = int(m_ref.group(2))
            v = int(m_ref.group(3))
            p = int(m_ref.group(4)) if m_ref.group(4) else fallback_pos
            if 1 <= b <= 66 and c >= 1 and v >= 1:
                return b, c, v, p

        m_num = RE_NUMERIC_BCV.match(ref.strip())
        if m_num:
            b = int(m_num.group(1))
            c = int(m_num.group(2))
            v = int(m_num.group(3))
            if 1 <= b <= 66 and c >= 1 and v >= 1:
                return b, c, v, fallback_pos

    if token_id:
        m_num2 = RE_NUMERIC_BCV.match(token_id.strip())
        if m_num2:
            b = int(m_num2.group(1))
            c = int(m_num2.group(2))
            v = int(m_num2.group(3))
            if 1 <= b <= 66 and c >= 1 and v >= 1:
                return b, c, v, fallback_pos

    return 0, 0, 0, fallback_pos


def normalize_strong(raw: str, testament: str) -> str:
    """Normaliza códigos Strong para formato H0001 / G0001 (preservando sufixo se existir)."""
    if not raw:
        return ""
    s = str(raw).strip().split()[0].strip(",;|")
    if not s:
        return ""
    # Remove chaves/colchetes eventuais
    s = s.strip("<>[]{}")
    m = re.match(r"^([HhGg])?0*(\d+)([a-zA-Z]?)$", s)
    if not m:
        return s
    prefix = (m.group(1) or ("H" if testament == "OT" else "G")).upper()
    digits = m.group(2)
    suffix = m.group(3).lower()
    return f"{prefix}{digits.zfill(4)}{suffix}"


def find_first_existing(base_dir: Path, candidates: Sequence[str]) -> Optional[Path]:
    """Retorna o primeiro arquivo existente entre caminhos relativos candidatos."""
    if not base_dir or not base_dir.exists():
        return None
    for rel in candidates:
        p = base_dir / rel
        if p.is_file() and p.stat().st_size > 0:
            return p
    return None


def find_first_existing_dir(base_dir: Path, candidates: Sequence[str]) -> Optional[Path]:
    """Retorna a primeira pasta não vazia entre caminhos relativos candidatos."""
    if not base_dir or not base_dir.exists():
        return None
    for rel in candidates:
        d = base_dir / rel
        if d.is_dir():
            try:
                next(d.iterdir())
                return d
            except StopIteration:
                continue
    return None


def discover_clear_bible_inputs(raw_root: Path) -> Dict[str, Optional[Path]]:
    """
    Localiza automaticamente os arquivos dos 4 repositórios Clear-Bible a partir da pasta raiz
    (ex.: EstudoBiblico/DadosBrutos/ClearBible ou pasta local onde foram extraídos os ZIPs).
    """
    he_roots = [raw_root / "macula-hebrew", raw_root / "macula-hebrew-main", raw_root]
    gr_roots = [raw_root / "macula-greek", raw_root / "macula-greek-main", raw_root]
    cond_roots = [raw_root / "nt-conditionals", raw_root / "nt-conditionals-main", raw_root]
    spk_roots = [raw_root / "speaker-quotations", raw_root / "speaker-quotations-main", raw_root]

    def pick_file(roots: Iterable[Path], rels: Sequence[str]) -> Optional[Path]:
        for r in roots:
            hit = find_first_existing(r, rels)
            if hit:
                return hit
        return None

    def pick_dir(roots: Iterable[Path], rels: Sequence[str]) -> Optional[Path]:
        for r in roots:
            hit = find_first_existing_dir(r, rels)
            if hit:
                return hit
        return None

    return {
        "hebrew_tsv": pick_file(he_roots, [
            "WLC/tsv/macula-hebrew.tsv",
            "macula-hebrew-main/WLC/tsv/macula-hebrew.tsv",
            "tsv/macula-hebrew.tsv",
            "macula-hebrew.tsv",
        ]),
        "hebrew_lowfat_dir": pick_dir(he_roots, [
            "WLC/lowfat",
            "macula-hebrew-main/WLC/lowfat",
            "lowfat",
        ]),
        "greek_sblgnt_tsv": pick_file(gr_roots, [
            "SBLGNT/tsv/macula-greek-SBLGNT.tsv",
            "macula-greek-main/SBLGNT/tsv/macula-greek-SBLGNT.tsv",
            "tsv/macula-greek-SBLGNT.tsv",
            "macula-greek-SBLGNT.tsv",
        ]),
        "greek_n1904_tsv": pick_file(gr_roots, [
            "Nestle1904/tsv/macula-greek-Nestle1904.tsv",
            "macula-greek-main/Nestle1904/tsv/macula-greek-Nestle1904.tsv",
            "tsv/macula-greek-Nestle1904.tsv",
            "macula-greek-Nestle1904.tsv",
        ]),
        "greek_clear_sources_dir": pick_dir(gr_roots, [
            "sources/Clear",
            "macula-greek-main/sources/Clear",
            "Clear",
        ]),
        "greek_sblgnt_lowfat_dir": pick_dir(gr_roots, [
            "SBLGNT/lowfat",
            "macula-greek-main/SBLGNT/lowfat",
        ]),
        "greek_n1904_lowfat_dir": pick_dir(gr_roots, [
            "Nestle1904/lowfat",
            "macula-greek-main/Nestle1904/lowfat",
        ]),
        "nt_conditionals_json": pick_file(cond_roots, [
            "data/json/nt-conditionals-sblgnt.json",
            "nt-conditionals-main/data/json/nt-conditionals-sblgnt.json",
            "json/nt-conditionals-sblgnt.json",
            "nt-conditionals-sblgnt.json",
        ]),
        "nt_non_conditionals_json": pick_file(cond_roots, [
            "data/json/nt-non-conditionals-sblgnt.json",
            "nt-conditionals-main/data/json/nt-non-conditionals-sblgnt.json",
            "json/nt-non-conditionals-sblgnt.json",
            "nt-non-conditionals-sblgnt.json",
        ]),
        "speaker_characters_file": pick_file(spk_roots, [
            "json/character_detail.semantic_data.json",
            "speaker-quotations-main/json/character_detail.semantic_data.json",
            "character_detail.semantic_data.json",
            "tsv/character_detail.semantic_data.tsv",
            "speaker-quotations-main/tsv/character_detail.semantic_data.tsv",
            "character_detail.semantic_data.tsv",
        ]),
        "speaker_projections_json": pick_file(spk_roots, [
            "json/SpeakerProjections-clear.json",
            "speaker-quotations-main/json/SpeakerProjections-clear.json",
            "SpeakerProjections-clear.json",
        ]),
        "speaker_alignment_tsv": pick_file(spk_roots, [
            "tsv/alignment-quotations-clear.tsv",
            "speaker-quotations-main/tsv/alignment-quotations-clear.tsv",
            "alignment-quotations-clear.tsv",
        ]),
    }


SCHEMA_SQL = """
CREATE TABLE macula_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE tokens (
  id TEXT NOT NULL,
  testament TEXT NOT NULL,        -- 'OT' | 'NT'
  edition TEXT NOT NULL,          -- 'WLC' | 'SBLGNT' | 'N1904'
  book INTEGER NOT NULL,          -- 1..66
  chapter INTEGER NOT NULL,
  verse INTEGER NOT NULL,
  pos_idx INTEGER NOT NULL,       -- ordem sequencial no versículo
  surface TEXT NOT NULL,          -- forma superficial (hebraico/aramaico ou grego)
  normalized TEXT,                -- forma normalizada / sem pontuação
  lemma TEXT,                     -- lema original
  translit TEXT,                  -- transliteração
  strong TEXT,                    -- Hxxxx / Gxxxx
  strong_ext TEXT,                -- strongnumberx (AT) ou código estendido
  pos TEXT,                       -- classe gramatical
  morph TEXT,                     -- código morfológico completo
  stem_or_tense TEXT,             -- tronco verbal (AT) ou tempo verbal (NT)
  voice TEXT,                     -- voz (NT)
  mood TEXT,                      -- modo (NT)
  gram_case TEXT,                 -- caso (NT) ou estado (AT)
  person TEXT,
  number TEXT,
  gender TEXT,
  gloss_en TEXT,                  -- glosa em inglês (Berean / SIL / Cherith)
  sense_id TEXT,                  -- SDBH (AT) ou wordsense (NT)
  sense_num TEXT,                 -- sensenumber (AT)
  ln_code TEXT,                   -- código Louw-Nida (NT)
  domain_code TEXT,               -- lexdomain (AT) ou domain (NT)
  core_domain TEXT,               -- coredomain (AT)
  contextual_domain TEXT,         -- contextualdomain (AT)
  semantic_frame TEXT,            -- frame (Agente / Verbo / Paciente)
  subj_ref TEXT,                  -- subjref
  participant_ref TEXT,           -- participantref / referent
  ketiv_qere TEXT,                -- variante Ketiv/Qere quando aplicável (AT)
  adjunct_type TEXT,              -- adjunct-types (NT)
  synonym_group TEXT,             -- grupo de sinônimos (NT)
  quote_depth INTEGER NOT NULL DEFAULT 0, -- profundidade de citação direta (0 = narração)
  PRIMARY KEY (edition, id)
);

CREATE TABLE syntax_trees (
  edition TEXT NOT NULL,          -- 'WLC' | 'SBLGNT' | 'N1904'
  book INTEGER NOT NULL,
  chapter INTEGER NOT NULL,
  verse INTEGER NOT NULL,
  tree_json TEXT NOT NULL,        -- árvore Lowfat compactada em JSON minificado
  clause_depth INTEGER NOT NULL DEFAULT 1,
  clause_count INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (edition, book, chapter, verse)
);

CREATE TABLE edition_diffs (
  book INTEGER NOT NULL,
  chapter INTEGER NOT NULL,
  verse INTEGER NOT NULL,
  sblgnt_text TEXT NOT NULL,
  n1904_text TEXT NOT NULL,
  sblgnt_only TEXT,               -- palavras exclusivas de SBLGNT (JSON array)
  n1904_only TEXT,                -- palavras exclusivas de Nestle 1904 (JSON array)
  diff_kind TEXT NOT NULL,        -- 'wording' | 'order' | 'missing_in_n1904' | 'missing_in_sblgnt'
  PRIMARY KEY (book, chapter, verse)
);

CREATE TABLE nt_conditionals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_id TEXT,
  book INTEGER NOT NULL,
  chapter INTEGER NOT NULL,
  verse_start INTEGER NOT NULL,
  verse_end INTEGER NOT NULL,
  ref_label TEXT,
  cond_class TEXT NOT NULL,       -- '1st' | '2nd' | '3rd' | '4th' | 'mixed' | 'implied' | 'other'
  probability TEXT,               -- classificação original de probabilidade/classe
  time_orientation TEXT,
  illocutionary_force TEXT,
  protasis_token_ids TEXT,        -- JSON array de xml:id
  apodosis_token_ids TEXT,        -- JSON array de xml:id
  protasis_text TEXT,
  apodosis_text TEXT,
  notes TEXT
);

CREATE TABLE nt_non_conditionals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_id TEXT,
  book INTEGER NOT NULL,
  chapter INTEGER NOT NULL,
  verse_start INTEGER NOT NULL,
  verse_end INTEGER NOT NULL,
  ref_label TEXT,
  category TEXT,
  token_ids TEXT,                 -- JSON array de xml:id
  greek_text TEXT,
  notes TEXT
);

CREATE TABLE speaker_characters (
  character_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  gender TEXT,
  age TEXT,
  divinity TEXT,
  max_speakers INTEGER,
  sdbh TEXT,
  louw_nida TEXT,
  aliases_json TEXT
);

CREATE TABLE speaker_quotations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  testament TEXT NOT NULL,        -- 'OT' | 'NT'
  book INTEGER NOT NULL,
  chapter_start INTEGER NOT NULL,
  verse_start INTEGER NOT NULL,
  chapter_end INTEGER NOT NULL,
  verse_end INTEGER NOT NULL,
  start_token_id TEXT,
  end_token_id TEXT,
  speaker_id TEXT NOT NULL,
  speaker_label TEXT NOT NULL,
  speaker_kind TEXT,              -- 'divine' | 'jesus' | 'angel' | 'human' | 'group' | 'adversary' | 'other'
  nesting_level INTEGER NOT NULL DEFAULT 1,
  delivery_type TEXT,
  ref_label TEXT
);

CREATE TABLE greek_synonyms (
  group_id TEXT NOT NULL,
  lemma TEXT NOT NULL,
  strong TEXT,
  gloss_en TEXT,
  notes TEXT,
  PRIMARY KEY (group_id, lemma)
);

CREATE TABLE greek_adjuncts (
  token_id TEXT NOT NULL,
  adjunct_type TEXT NOT NULL,
  subtype TEXT,
  PRIMARY KEY (token_id, adjunct_type)
);
"""

INDEXES_SQL = """
CREATE INDEX idx_tokens_bcv ON tokens(edition, book, chapter, verse, pos_idx);
CREATE INDEX idx_tokens_strong ON tokens(strong, edition, book);
CREATE INDEX idx_tokens_lemma ON tokens(lemma, edition, book);
CREATE INDEX idx_tokens_sense ON tokens(sense_id, edition, book);
CREATE INDEX idx_tokens_ln ON tokens(ln_code, book);
CREATE INDEX idx_tokens_domain ON tokens(domain_code, edition, book);
CREATE INDEX idx_tokens_partref ON tokens(participant_ref, book, chapter);
CREATE INDEX idx_tokens_pos_mood ON tokens(edition, book, pos, mood, voice, stem_or_tense);

CREATE INDEX idx_trees_bcv ON syntax_trees(book, chapter, verse, edition);

CREATE INDEX idx_nt_cond_bcv ON nt_conditionals(book, chapter, verse_start, verse_end);
CREATE INDEX idx_nt_cond_class ON nt_conditionals(cond_class, book);

CREATE INDEX idx_nt_noncond_bcv ON nt_non_conditionals(book, chapter, verse_start, verse_end);

CREATE INDEX idx_spk_bcv ON speaker_quotations(book, chapter_start, verse_start, chapter_end, verse_end);
CREATE INDEX idx_spk_speaker ON speaker_quotations(speaker_id, book);
CREATE INDEX idx_spk_kind ON speaker_quotations(speaker_kind, book);

CREATE INDEX idx_gr_syn_lemma ON greek_synonyms(lemma);
CREATE INDEX idx_gr_adj_type ON greek_adjuncts(adjunct_type);
"""


def init_database(db_path: Path) -> sqlite3.Connection:
    """Cria um banco SQLite novo e otimizado para inserção em massa."""
    db_path.parent.mkdir(parents=True, exist_ok=True)
    if db_path.exists():
        db_path.unlink()

    conn = sqlite3.connect(str(db_path))
    conn.execute("PRAGMA page_size = 4096;")
    conn.execute("PRAGMA journal_mode = OFF;")
    conn.execute("PRAGMA synchronous = OFF;")
    conn.execute("PRAGMA temp_store = MEMORY;")
    conn.execute("PRAGMA cache_size = -64000;")
    conn.executescript(SCHEMA_SQL)
    conn.commit()
    return conn


def finalize_database(conn: sqlite3.Connection, meta: Dict[str, str]) -> None:
    """Grava metadados, cria índices B-Tree e compacta o arquivo final para leitura no Android."""
    conn.executemany(
        "INSERT OR REPLACE INTO macula_meta(key, value) VALUES (?, ?)",
        [(str(k), str(v)) for k, v in meta.items()],
    )
    conn.commit()
    conn.executescript(INDEXES_SQL)
    conn.commit()
    conn.execute("ANALYZE;")
    conn.execute("VACUUM;")
    conn.commit()


# FIM schema.py

#!/usr/bin/env python3
"""
Compilador unificado do banco SQLite off-line `macula_bible.db` para o aplicativo Estudo Bíblico.
Combina os 4 repositórios Clear-Bible em um único arquivo SQLite indexado:
  1. Clear-Bible/macula-hebrew      (WLC TSV + árvores Lowfat AT)
  2. Clear-Bible/macula-greek       (SBLGNT + Nestle 1904 TSVs + sources/Clear + árvores Lowfat NT)
  3. Clear-Bible/nt-conditionals    (Condicionais e Não-Condicionais do NT Grego — SBLGNT)
  4. Clear-Bible/speaker-quotations (Falantes, citações aninhadas e `quote_depth` nos 66 livros)

Uso:
  python scripts/build_macula_db.py --raw-dir "CAMINHO/DadosBrutos/ClearBible" --out "macula_bible.db"
  python scripts/build_macula_db.py --raw-dir "CAMINHO/DadosBrutos/ClearBible" --check-only
"""

from __future__ import annotations

import argparse
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, Optional

# Garante importação do pacote irmão `macula_builder` independente do diretório atual
SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from macula_builder.parse_extras import (  # noqa: E402
    import_lowfat_trees,
    import_nt_conditionals,
    import_speaker_quotations,
)
from macula_builder.parse_tokens import (  # noqa: E402
    build_greek_edition_diffs,
    import_greek_clear_extras,
    import_macula_tsv,
)
from macula_builder.schema import (  # noqa: E402
    SCHEMA_VERSION,
    discover_clear_bible_inputs,
    finalize_database,
    init_database,
)


def _format_mb(num_bytes: int) -> str:
    return f"{num_bytes / (1024 * 1024):.2f} MB"


def _guess_default_raw_dir() -> Path:
    candidates = [
        Path("/storage/emulated/0/EstudoBiblico/DadosBrutos/ClearBible"),
        Path.cwd() / "EstudoBiblico" / "DadosBrutos" / "ClearBible",
        Path.cwd() / "DadosBrutos" / "ClearBible",
        Path.cwd(),
    ]
    for c in candidates:
        if c.is_dir():
            found = discover_clear_bible_inputs(c)
            if any(found.values()):
                return c
    return Path.cwd()


def _guess_default_out_path(raw_dir: Path) -> Path:
    # Se estiver dentro de EstudoBiblico/DadosBrutos/ClearBible, grava direto em Bancos/MACULA/
    if raw_dir.name.lower() == "clearbible" and raw_dir.parent.name.lower() == "dadosbrutos":
        return raw_dir.parent.parent / "Bancos" / "MACULA" / "macula_bible.db"
    return Path.cwd() / "macula_bible.db"


def _print_input_checklist(inputs: Dict[str, Optional[Path]]) -> int:
    labels = [
        ("hebrew_tsv", True, "MACULA Hebrew — WLC TSV"),
        ("hebrew_lowfat_dir", False, "MACULA Hebrew — Árvores Lowfat (AT)"),
        ("greek_sblgnt_tsv", True, "MACULA Greek — SBLGNT TSV"),
        ("greek_n1904_tsv", True, "MACULA Greek — Nestle 1904 TSV"),
        ("greek_clear_sources_dir", False, "MACULA Greek — sources/Clear (Sinônimos/Adjuntos)"),
        ("greek_sblgnt_lowfat_dir", False, "MACULA Greek — Árvores Lowfat (SBLGNT)"),
        ("greek_n1904_lowfat_dir", False, "MACULA Greek — Árvores Lowfat (Nestle 1904)"),
        ("nt_conditionals_json", True, "NT Conditionals — SBLGNT JSON"),
        ("nt_non_conditionals_json", True, "NT Non-Conditionals — SBLGNT JSON"),
        ("speaker_characters_file", True, "Speaker Quotations — Falantes (JSON/TSV)"),
        ("speaker_projections_json", True, "Speaker Quotations — Projeções Clear (JSON)"),
        ("speaker_alignment_tsv", True, "Speaker Quotations — Citações por Palavra (TSV)"),
    ]

    found_any = 0
    print("\n=== Conferência dos arquivos Clear-Bible ===")
    for key, required, label in labels:
        p = inputs.get(key)
        tag = "[ESSENCIAL]" if required else "[OPCIONAL] "
        if p and p.exists():
            found_any += 1
            if p.is_file():
                extra = _format_mb(p.stat().st_size)
            else:
                extra = f"{sum(1 for _ in p.rglob('*') if _.is_file())} arquivo(s)"
            print(f"  OK     {tag} {label}\n         -> {p} ({extra})")
        else:
            print(f"  FALTA  {tag} {label}")
    print("=" * 44)
    return found_any


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Compila o banco SQLite unificado `macula_bible.db` a partir dos repositórios Clear-Bible."
    )
    parser.add_argument(
        "--raw-dir",
        type=Path,
        default=None,
        help="Pasta contendo as pastas macula-hebrew, macula-greek, nt-conditionals e speaker-quotations.",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=None,
        help="Caminho final do arquivo `macula_bible.db` a ser gerado.",
    )
    parser.add_argument(
        "--skip-lowfat",
        action="store_true",
        help="Pula a importação das árvores sintáticas XML Lowfat (gera um banco menor e mais rápido).",
    )
    parser.add_argument(
        "--skip-n1904",
        action="store_true",
        help="Pula a importação da edição Nestle 1904 (mantém apenas WLC + SBLGNT).",
    )
    parser.add_argument(
        "--check-only",
        action="store_true",
        help="Apenas verifica quais arquivos foram encontrados sem gerar o banco.",
    )
    args = parser.parse_args()

    raw_dir = (args.raw_dir or _guess_default_raw_dir()).resolve()
    out_path = (args.out or _guess_default_out_path(raw_dir)).resolve()

    print(f"Pasta de entrada : {raw_dir}")
    print(f"Banco de saída   : {out_path}")

    inputs = discover_clear_bible_inputs(raw_dir)
    found_any = _print_input_checklist(inputs)

    if args.check_only:
        return 0 if found_any > 0 else 1

    if not inputs.get("hebrew_tsv") and not inputs.get("greek_sblgnt_tsv") and not inputs.get("greek_n1904_tsv"):
        print("\n[ERRO] Nenhum TSV principal do MACULA (hebrew ou greek) foi encontrado na pasta informada.")
        print("Informe o caminho correto com: python scripts/build_macula_db.py --raw-dir \"CAMINHO\"")
        return 2

    t0 = time.time()
    print("\n1/6 Inicializando banco SQLite...")
    conn = init_database(out_path)

    he_stats = {"rows_inserted": 0, "verses_seen": 0}
    sbl_stats = {"rows_inserted": 0, "verses_seen": 0}
    n1904_stats = {"rows_inserted": 0, "verses_seen": 0}

    try:
        print("2/6 Importando tokens (AT Hebraico/Aramaico + NT Grego)...")
        if inputs.get("hebrew_tsv"):
            he_stats = import_macula_tsv(conn, inputs["hebrew_tsv"], testament="OT", edition="WLC")
            print(f"  -> WLC (AT): {he_stats['rows_inserted']:,} morfemas em {he_stats['verses_seen']:,} versículos.")

        if inputs.get("greek_sblgnt_tsv"):
            sbl_stats = import_macula_tsv(conn, inputs["greek_sblgnt_tsv"], testament="NT", edition="SBLGNT")
            print(f"  -> SBLGNT (NT): {sbl_stats['rows_inserted']:,} palavras em {sbl_stats['verses_seen']:,} versículos.")

        if not args.skip_n1904 and inputs.get("greek_n1904_tsv"):
            n1904_stats = import_macula_tsv(conn, inputs["greek_n1904_tsv"], testament="NT", edition="N1904")
            print(f"  -> Nestle 1904 (NT): {n1904_stats['rows_inserted']:,} palavras em {n1904_stats['verses_seen']:,} versículos.")

        # Índices temporários para acelerar os UPDATEs das camadas extras em lote
        conn.execute("CREATE INDEX IF NOT EXISTS _tmp_tokens_id ON tokens(id);")
        conn.execute("CREATE INDEX IF NOT EXISTS _tmp_tokens_nt_lemma ON tokens(testament, lemma);")
        conn.commit()

        print("3/6 Importando camadas extras Clear (sinônimos, adjuntos, sentidos) e diferenças SBLGNT × Nestle 1904...")
        extras_stats = import_greek_clear_extras(conn, inputs.get("greek_clear_sources_dir"))
        print(
            f"  -> Sinônimos: {extras_stats['synonyms']:,} • Adjuntos: {extras_stats['adjuncts']:,} "
            f"• Sentidos atualizados: {extras_stats['wordsenses_updated']:,}"
        )

        diffs_count = 0
        if sbl_stats["rows_inserted"] > 0 and n1904_stats["rows_inserted"] > 0:
            diffs_count = build_greek_edition_diffs(conn)
            print(f"  -> Diferenças textuais SBLGNT × Nestle 1904: {diffs_count:,} versículo(s).")

        print("4/6 Importando Condicionais do NT e Falantes/Citações (AT + NT)...")
        cond_stats = import_nt_conditionals(
            conn,
            inputs.get("nt_conditionals_json"),
            inputs.get("nt_non_conditionals_json"),
        )
        print(
            f"  -> Condicionais NT: {cond_stats['conditionals']:,} • "
            f"Não-condicionais NT: {cond_stats['non_conditionals']:,}"
        )

        spk_stats = import_speaker_quotations(
            conn,
            inputs.get("speaker_characters_file"),
            inputs.get("speaker_projections_json"),
            inputs.get("speaker_alignment_tsv"),
        )
        print(
            f"  -> Falantes: {spk_stats['characters']:,} • Citações: {spk_stats['quotations']:,} • "
            f"Tokens com quote_depth: {spk_stats['tokens_depth_updated']:,}"
        )

        tree_wlc = {"verses": 0, "files": 0}
        tree_sbl = {"verses": 0, "files": 0}
        tree_n1904 = {"verses": 0, "files": 0}

        if args.skip_lowfat:
            print("5/6 Pulando árvores sintáticas Lowfat (--skip-lowfat).")
        else:
            print("5/6 Importando árvores sintáticas Lowfat...")
            if inputs.get("hebrew_lowfat_dir"):
                tree_wlc = import_lowfat_trees(conn, inputs["hebrew_lowfat_dir"], edition="WLC")
                print(f"  -> Árvores WLC (AT): {tree_wlc['verses']:,} versículos ({tree_wlc['files']} XMLs).")
            if inputs.get("greek_sblgnt_lowfat_dir"):
                tree_sbl = import_lowfat_trees(conn, inputs["greek_sblgnt_lowfat_dir"], edition="SBLGNT")
                print(f"  -> Árvores SBLGNT (NT): {tree_sbl['verses']:,} versículos ({tree_sbl['files']} XMLs).")
            if not args.skip_n1904 and inputs.get("greek_n1904_lowfat_dir"):
                tree_n1904 = import_lowfat_trees(conn, inputs["greek_n1904_lowfat_dir"], edition="N1904")
                print(f"  -> Árvores Nestle 1904 (NT): {tree_n1904['verses']:,} versículos ({tree_n1904['files']} XMLs).")

        print("6/6 Criando índices B-Tree finais e compactando (ANALYZE + VACUUM)...")
        conn.execute("DROP INDEX IF EXISTS _tmp_tokens_id;")
        conn.execute("DROP INDEX IF EXISTS _tmp_tokens_nt_lemma;")
        conn.commit()

        meta = {
            "schema_version": SCHEMA_VERSION,
            "built_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "tokens_wlc": str(he_stats["rows_inserted"]),
            "tokens_sblgnt": str(sbl_stats["rows_inserted"]),
            "tokens_n1904": str(n1904_stats["rows_inserted"]),
            "edition_diffs": str(diffs_count),
            "nt_conditionals": str(cond_stats["conditionals"]),
            "nt_non_conditionals": str(cond_stats["non_conditionals"]),
            "speaker_characters": str(spk_stats["characters"]),
            "speaker_quotations": str(spk_stats["quotations"]),
            "trees_wlc": str(tree_wlc["verses"]),
            "trees_sblgnt": str(tree_sbl["verses"]),
            "trees_n1904": str(tree_n1904["verses"]),
            "attribution": "Clear-Bible (MACULA Hebrew/Greek CC BY 4.0, WLC PD, SBLGNT, Nestle1904, Berean Gloss PD, SDBH CC BY-SA 4.0, NT-Conditionals, Speaker-Quotations)",
        }
        finalize_database(conn, meta)
    finally:
        conn.close()

    elapsed = time.time() - t0
    final_size = out_path.stat().st_size if out_path.exists() else 0
    print("\n=== Compilação concluída com sucesso! ===")
    print(f"Arquivo gerado : {out_path}")
    print(f"Tamanho final  : {_format_mb(final_size)}")
    print(f"Tempo total    : {elapsed:.1f}s")
    print("\nPróximo passo no tablet:")
    print("  Copie `macula_bible.db` para `EstudoBiblico/Download/` (o app moverá automaticamente")
    print("  e vinculará o banco) ou direto para `EstudoBiblico/Bancos/MACULA/macula_bible.db`.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

# FIM build_macula_db.py

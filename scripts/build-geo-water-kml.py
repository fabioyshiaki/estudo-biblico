#!/usr/bin/env python3
"""
Corpos d'água detalhados do módulo GeografiaBiblica.ebapp (chave `agua`).

Baixa o KML oficial do OpenBible.info (https://a.openbible.info/geo/kmls/water.kml,
licença CC BY 4.0 — crédito declarado no módulo) e substitui a geometria
esquemática das feições correspondentes pelas linhas/polígonos detalhados,
mantendo título pt-BR (padrão ARC), categoria e nota já existentes no módulo.
Feições do KML sem correspondente entram com nome pt-BR; feições do módulo
sem correspondente no KML ficam intactas. As demais chaves do módulo
(lugares, rotas, fotos, ligados) são preservadas byte a byte: o script copia
o arquivo e só reescreve `agua`, a versão em Details e metadados de fonte.

Uso:
  python3 scripts/build-geo-water-kml.py \
      --ebapp ~/workspace/your_files/GeografiaBiblica.ebapp \
      [--kml /caminho/water.kml] [--saida /caminho/GeografiaBiblica.ebapp]

Sem --kml, baixa da URL oficial. Sem --saida, regrava o próprio --ebapp
(escrita atômica via arquivo temporário ao lado).
"""

import argparse
import datetime
import json
import shutil
import sqlite3
import sys
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

KML_URL = "https://a.openbible.info/geo/kmls/water.kml"
KML_NS = {"k": "http://earth.google.com/kml/2.1"}
CHUNK_CHARS = 350_000  # mesmo tamanho de parte das outras chaves do módulo
GEOMETRY_SOURCE = "OpenBible.info — water.kml (CC BY 4.0)"

# Nome no KML -> correspondência no módulo atual.
# "titulos": títulos existentes substituídos (o primeiro com nota é a base;
# duplicatas curada+detalhada do mesmo rio viram uma feição só).
# Sem "titulos": feição nova, com título/nota pt-BR (padrão ARC).
KML_MAP = {
    "Abana": {"titulos": ["Rio Abana (Barada — Damasco)", "Abana"]},
    "Arnon": {"titulos": ["Rio Arnom"]},
    "Besor": {"titulos": ["Ribeiro de Besor", "Besor"]},
    "Brook of Egypt": {"titulos": ["Ribeiro do Egito (Wadi el-Arish)"]},
    "Chebar": {"titulos": ["Rio / Canal Quebar (Babilônia)"]},
    "Euphrates": {"titulos": ["Rio Eufrates"]},
    "Habor": {"titulos": ["Rio Habor (Gozã — Exílio Assírio)", "Habor"]},
    "Jabbok": {"titulos": ["Rio Jaboque"]},
    "Jordan": {"titulos": ["Rio Jordão"]},
    "Kanah 1": {"titulos": ["Caná"]},
    "Kishon": {"titulos": ["Rio Quisom"]},
    "Nile": {"titulos": ["Rio Nilo (e Delta)"]},
    "Pharpar": {"titulos": ["Farpar"]},
    "Shihor-libnath": {
        "titulos": ["Sior-Libnate"],
        "titulo": "Sior-Libnate",
        "featureType": "river",
        "waterCategory": "rivers",
        "note": "Ribeiro junto ao Carmelo, no limite da herança de Aser (Js 19:26).",
    },
    "Tigris": {"titulos": ["Rio Tigre (Hidequel)"]},
    "Ulai": {
        "titulos": ["Rio Ulai"],
        "titulo": "Rio Ulai",
        "featureType": "river",
        "waterCategory": "rivers",
        "note": "Rio junto a Susã, na visão de Daniel (Dn 8:2,16).",
    },
    "Zered": {"titulos": ["Ribeiro de Zerede (Wadi el-Hasa)"]},
    "Salt Sea": {"titulos": ["Mar Morto (Lago Salgado)"]},
    "Sea of Galilee": {"titulos": ["Mar da Galileia (Lago de Genesaré / Quinerete)"]},
    "Syrtis": {
        "titulos": ["Sirte (Baixios da Sirte)"],
        "titulo": "Sirte (Baixios da Sirte)",
        "featureType": "sea",
        "waterCategory": "seas",
        "note": "Baixios ao largo da Líbia, temidos na viagem de Paulo para Roma (At 27:17).",
    },
}


def parse_kml(data: bytes):
    """Devolve {nome: geometria GeoJSON} com coordenadas [lng, lat] 6 casas."""
    root = ET.fromstring(data)
    geometries = {}
    for placemark in root.findall(".//k:Placemark", KML_NS):
        name = (placemark.findtext("k:name", default="", namespaces=KML_NS) or "").strip()
        if not name:
            continue
        lines = placemark.findall(".//k:LineString", KML_NS)
        polygons = placemark.findall(".//k:Polygon", KML_NS)
        if lines:
            coords = []
            for line in lines:
                coords.extend(parse_coordinates(
                    line.findtext("k:coordinates", default="", namespaces=KML_NS)))
            if len(coords) >= 2:
                geometries[name] = {"type": "LineString", "coordinates": coords}
        elif polygons:
            rings = []
            for polygon in polygons:
                for ring in polygon.findall(".//k:LinearRing", KML_NS):
                    coords = parse_coordinates(
                        ring.findtext("k:coordinates", default="", namespaces=KML_NS))
                    if len(coords) >= 4:
                        if coords[0] != coords[-1]:
                            coords.append(coords[0])
                        rings.append(coords)
            if rings:
                geometries[name] = {"type": "Polygon", "coordinates": rings}
    return geometries


def parse_coordinates(text: str):
    coords = []
    for token in (text or "").split():
        parts = token.split(",")
        if len(parts) < 2:
            continue
        point = [round(float(parts[0]), 6), round(float(parts[1]), 6)]
        if not coords or coords[-1] != point:
            coords.append(point)
    return coords


def count_points(geometry) -> int:
    coords = geometry.get("coordinates") or []
    if geometry.get("type") == "Polygon":
        return sum(len(ring) for ring in coords)
    return len(coords)


def load_json_key(db, key):
    rows = db.execute(
        "SELECT dados FROM EbDados WHERE chave = ? ORDER BY parte ASC", (key,)
    ).fetchall()
    if not rows:
        raise SystemExit(f"chave {key!r} não encontrada no módulo")
    return json.loads("".join(row[0] for row in rows))


def build_water_payload(current: dict, kml_geometries: dict) -> dict:
    features = list(current.get("features") or [])
    replaced = 0
    added = 0
    kml_points = 0
    missing = []

    for kml_name, spec in KML_MAP.items():
        geometry = kml_geometries.get(kml_name)
        if geometry is None:
            missing.append(kml_name)
            continue
        kml_points += count_points(geometry)
        titles = spec.get("titulos") or []
        matched_idx = [
            i for i, f in enumerate(features)
            if (f.get("properties") or {}).get("title") in titles
        ]
        if matched_idx:
            matched = [features[i] for i in matched_idx]
            base = next(
                (f for f in matched if (f.get("properties") or {}).get("note")),
                matched[0],
            )
            properties = dict(base.get("properties") or {})
            place_idx = next(
                ((f.get("properties") or {}).get("placeIdx")
                 for f in matched
                 if (f.get("properties") or {}).get("placeIdx") is not None),
                None,
            )
            if place_idx is not None:
                properties["placeIdx"] = place_idx
            insert_at = matched_idx[0]
            for i in reversed(matched_idx):
                del features[i]
            replaced += 1
        else:
            properties = {
                "title": spec["titulo"],
                "featureType": spec["featureType"],
                "kind": "water",
                "waterCategory": spec["waterCategory"],
                "note": spec["note"],
            }
            insert_at = len(features)
            added += 1
        properties["nameEn"] = kml_name
        properties["kind"] = "water"
        properties["geometrySource"] = GEOMETRY_SOURCE
        features.insert(insert_at, {
            "type": "Feature",
            "properties": properties,
            "geometry": geometry,
        })

    if missing:
        raise SystemExit(f"KML sem as feições esperadas: {', '.join(missing)}")

    counts = {"rivers": 0, "lakes": 0, "seas": 0, "oceans": 0, "other": 0}
    for feature in features:
        category = (feature.get("properties") or {}).get("waterCategory") or "other"
        counts[category] = counts.get(category, 0) + 1

    return {
        "v": 3,
        "type": "FeatureCollection",
        "source": (
            "Hidrografia bíblica curada + geometrias detalhadas do "
            "OpenBible.info (water.kml, CC BY 4.0)"
        ),
        "sourceUrl": KML_URL,
        "license": "CC BY 4.0 (OpenBible.info)",
        "waterCount": len(features),
        "counts": counts,
        "kmlFeatureCount": len(KML_MAP),
        "kmlPointCount": kml_points,
        "kmlReplacedCount": replaced,
        "kmlAddedCount": added,
        "features": features,
    }


def bump_version(version: str) -> str:
    parts = str(version or "1.0").strip().split(".")
    try:
        numbers = [int(p) for p in parts]
    except ValueError:
        return "1.1"
    while len(numbers) < 2:
        numbers.append(0)
    numbers[-1] += 1
    return ".".join(str(n) for n in numbers)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ebapp", required=True, help="módulo GeografiaBiblica.ebapp atual")
    parser.add_argument("--kml", help="water.kml local (sem isto, baixa da URL oficial)")
    parser.add_argument("--saida", help="arquivo de saída (padrão: o próprio --ebapp)")
    args = parser.parse_args()

    ebapp_path = Path(args.ebapp).expanduser()
    out_path = Path(args.saida).expanduser() if args.saida else ebapp_path
    if not ebapp_path.is_file():
        raise SystemExit(f"módulo não encontrado: {ebapp_path}")

    if args.kml:
        kml_data = Path(args.kml).expanduser().read_bytes()
    else:
        request = urllib.request.Request(KML_URL, headers={"User-Agent": "GoBible-build"})
        with urllib.request.urlopen(request, timeout=60) as response:
            kml_data = response.read()
    geometries = parse_kml(kml_data)
    unknown = sorted(set(geometries) - set(KML_MAP))
    if unknown:
        print(f"aviso: feições do KML sem correspondência (ignoradas): {unknown}",
              file=sys.stderr)

    tmp_path = out_path.with_suffix(out_path.suffix + ".tmp")
    shutil.copyfile(ebapp_path, tmp_path)
    try:
        db = sqlite3.connect(tmp_path)
        try:
            before = {
                key: load_json_key(db, key)
                for (key,) in db.execute(
                    "SELECT DISTINCT chave FROM EbDados WHERE chave != 'agua'")
            }
            current_water = load_json_key(db, "agua")
            payload = build_water_payload(current_water, geometries)
            text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))

            db.execute("DELETE FROM EbDados WHERE chave = 'agua'")
            for parte, start in enumerate(range(0, len(text), CHUNK_CHARS)):
                db.execute(
                    "INSERT INTO EbDados (chave, parte, dados) VALUES ('agua', ?, ?)",
                    (parte, text[start:start + CHUNK_CHARS]),
                )

            row = db.execute(
                "SELECT version, description, information FROM Details LIMIT 1"
            ).fetchone()
            old_version = row[0] if row else "1.0"
            new_version = bump_version(old_version)
            credit = (" Corpos d'água com geometrias detalhadas do OpenBible.info "
                      "(water.kml, CC BY 4.0).")
            description = row[1] or ""
            information = row[2] or ""
            if "water.kml" not in description:
                description += credit
            if "water.kml" not in information:
                information += credit
            db.execute(
                "UPDATE Details SET version = ?, publishDate = ?, "
                "description = ?, information = ?",
                (new_version, datetime.date.today().isoformat(),
                 description, information),
            )
            db.execute(
                "INSERT OR REPLACE INTO EbAppMeta (chave, valor) VALUES ('fonte_agua', ?)",
                (f"{GEOMETRY_SOURCE} — {KML_URL}",),
            )
            db.execute(
                "INSERT OR REPLACE INTO EbAppMeta (chave, valor) VALUES ('licenca_agua', ?)",
                ("CC BY 4.0 (OpenBible.info)",),
            )
            db.commit()

            # Demais conjuntos intactos (mesmo JSON de antes).
            for key, value in before.items():
                assert load_json_key(db, key) == value, f"chave {key} alterada"
            assert load_json_key(db, "agua") == payload
            integrity = db.execute("PRAGMA integrity_check").fetchone()[0]
            assert integrity == "ok", integrity
        finally:
            db.close()
        tmp_path.replace(out_path)
    except BaseException:
        tmp_path.unlink(missing_ok=True)
        raise

    print(json.dumps({
        "saida": str(out_path),
        "versaoAnterior": old_version,
        "versaoNova": new_version,
        "aguaFeatures": payload["waterCount"],
        "counts": payload["counts"],
        "kmlFeatures": payload["kmlFeatureCount"],
        "kmlPoints": payload["kmlPointCount"],
        "substituidas": payload["kmlReplacedCount"],
        "adicionadas": payload["kmlAddedCount"],
        "aguaJsonChars": len(text),
        "tamanhoBytes": out_path.stat().st_size,
    }, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

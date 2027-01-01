#!/usr/bin/env python3
"""Photo ID's second label list: the species of Australia and New Zealand.

The main list (bioclip_export.py) holds what people photograph in Europe and the
US. A label only ever competes for a photo's top 3, so southern names in that
list would cost northern readers accuracy and a new 11 MB download and gain them
nothing. They ship as a second matrix and labels file that only readers in the
region load (src/lib/bioclip/classify.ts), index-aligned like the main pair.

    python backend/tools/bioclip_anz.py --stage names         # iNat -> anz_counts.json, anz_lineages.json
    python backend/tools/bioclip_anz.py --stage text-matrix   # the matrix + labels file that ship
    python backend/tools/bioclip_export.py --stage kinds      # after a catalog or toxic change, no model needed

The sweep behind LIMITS is in funges-lab, qa/photo-id/2026-12-27-anz-coverage.md.
"""
import argparse
import csv
import gzip
import json
import urllib.request

from bioclip_export import (
    ANZ_LABELS_TS,
    ANZ_ONLY,
    ANZ_TEXT_MATRIX,
    _embed_prompts,
    _shipped_labels,
    caution_genera,
    label_kind,
    label_literals,
    narrow_to_fp16,
)
from bioclip_spike import (
    CACHE,
    CATALOG,
    CATALOG_NAMES,
    RANKS,
    TOXIC_NAMES,
    _get_json,
    taxonomic_prompt,
)
from bioclip_wide_vocab import KINGDOMS, PAGE_CAP

PLACES = {"AU": 6744, "NZ": 6803}
COUNTS = CACHE / "anz_counts.json"
LINEAGES = CACHE / "anz_lineages.json"
# iNaturalist's whole species tree in one file (open data), instead of 13,000 names
# through the API at 30 a call.
TAXA_URL = "https://inaturalist-open-data.s3.amazonaws.com/taxa.csv.gz"
TAXA = CACHE / "taxa.csv.gz"

# Names added on top of the main list, most sighted in either country first. The
# app's own species and the poisonous ones ship whatever their rank.
LIMITS = {"Fungi": 1000, "Plantae": 3000}

# App species the model barely knows under today's name. Their row is the average of
# today's prompt and these: the name they carried when the model's training photos
# were labelled. Measured on fresh photos (lab report above); adding the genus or the
# common name to all of them named more, but also claimed other species' photos,
# poisonous ones among them.
FORMER_NAMES = {
    "Auricularia cornea": "Auricularia polytricha",
    "Cantharellus concinnus": "Cantharellus cibarius",
    "Hydnum crocidens": "Hydnum repandum",
    "Piper excelsum": "Macropiper excelsum",
    "Syzygium smithii": "Acmena smithii",
}
# Its former name covers every golden chanterelle, so this one needs more.
COMMON_NAMES = {"Cantharellus concinnus": "Australian chanterelle"}


def stage_names():
    counts = {}
    for place, place_id in PLACES.items():
        for kingdom, taxon_id in KINGDOMS.items():
            for page in range(1, 11):
                results = _get_json(
                    "/observations/species_counts",
                    {
                        "taxon_id": taxon_id,
                        "quality_grade": "research",
                        "place_id": place_id,
                        "per_page": PAGE_CAP,
                        "page": page,
                    },
                )["results"]
                for row in results:
                    taxon = row["taxon"]
                    if taxon["rank"] != "species":
                        continue
                    entry = counts.setdefault(
                        taxon["name"],
                        {"id": taxon["id"], "kingdom": kingdom, "AU": 0, "NZ": 0},
                    )
                    entry[place] = row["count"]
                if len(results) < PAGE_CAP:
                    break
            print(f"{place} {kingdom}: {len(counts)} names so far")
    COUNTS.write_text(json.dumps(counts))

    if not TAXA.exists():
        print(f"downloading {TAXA_URL}")
        urllib.request.urlretrieve(TAXA_URL, TAXA)
    by_id = {row["id"]: name for name, row in counts.items()}
    # A name without sightings of its own (the genus Carpobrotus) is found by name.
    unseen = ANZ_ONLY - set(counts)
    ranked, rows = {}, {}
    with gzip.open(TAXA, "rt", encoding="utf-8") as f:
        for row in csv.DictReader(f, delimiter="\t"):
            taxon_id = int(row["taxon_id"])
            if row["rank"] in RANKS:
                ranked[taxon_id] = (row["rank"], row["name"])
            if taxon_id in by_id:
                rows[by_id[taxon_id]] = row
            elif row["name"] in unseen and row["active"] == "true":
                if {"47126", "47170"} & set(row["ancestry"].split("/")):
                    rows[row["name"]] = row
    lineages = {}
    for name, row in rows.items():
        path = [int(i) for i in [*row["ancestry"].split("/"), row["taxon_id"]]]
        lineages[name] = dict(ranked[i] for i in path if i in ranked)
        if row["rank"] == "species":
            lineages[name]["species"] = name  # the file can lag a rename
    LINEAGES.write_text(json.dumps(lineages))
    print(f"{len(lineages)} of {len(counts)} names have a lineage")


def anz_labels(counts, lineages, shipped, limits):
    """The rows to ship: the app's and the poisonous ones, then the most sighted."""
    # A genus-level entry stands for all its species: see build_vocabulary.
    genus_level = {name for name, rank in CATALOG if rank == "genus"}

    def usable(name):
        return (
            name in lineages
            and name not in shipped
            and name not in ANZ_ONLY
            and " sp. " not in name
            and "'" not in name
            and name.split(" ")[0] not in genus_level
        )

    ranked = sorted(filter(usable, counts), key=lambda n: (-max(counts[n]["AU"], counts[n]["NZ"]), n))
    picked = []
    for kingdom, limit in limits.items():
        names = [n for n in ranked if counts[n]["kingdom"] == kingdom][:limit]
        fewest = max(counts[names[-1]]["AU"], counts[names[-1]]["NZ"]) if names else 0
        print(f"{kingdom}: {len(names)} names (fewest sightings kept: {fewest})")
        picked += names
    return sorted(ANZ_ONLY) + sorted(picked)


def prompts(name, lineage):
    """Every wording whose average is the label's row; one for nearly all names."""
    prompt = taxonomic_prompt(lineage)
    out = [prompt]
    if name in COMMON_NAMES:
        common = COMMON_NAMES[name]
        out += [
            f"a photo of {name}.",
            f"a photo of {common}.",
            f"{prompt[:-1]} with common name {common}.",
            f"a photo of {name} with common name {common}.",
        ]
    if name in FORMER_NAMES:
        former = FORMER_NAMES[name]
        out.append(
            taxonomic_prompt({**lineage, "genus": former.split(" ")[0], "species": former})
        )
    return out


def embed_labels(labels, lineages):
    """One L2-normalised row per label, averaged over its wordings."""
    import numpy as np

    wordings = [prompts(name, lineages[name]) for name in labels]
    rows = iter(_embed_prompts([prompt for group in wordings for prompt in group]))
    matrix = np.stack([np.mean([next(rows) for _ in group], axis=0) for group in wordings])
    return matrix / np.linalg.norm(matrix, axis=1, keepdims=True)


def stage_text_matrix():
    counts = json.loads(COUNTS.read_text())
    lineages = json.loads(LINEAGES.read_text())
    shipped = set(_shipped_labels()[0])

    # Every catalog and toxic name needs a row in exactly one of the two lists.
    homeless = (CATALOG_NAMES | TOXIC_NAMES) - shipped - ANZ_ONLY
    if homeless or ANZ_ONLY & shipped:
        raise SystemExit(
            f"in neither list: {sorted(homeless)}; in both: {sorted(ANZ_ONLY & shipped)}. "
            "Update ANZ_ONLY in bioclip_export.py."
        )
    labels = anz_labels(counts, lineages, shipped, LIMITS)
    matrix = narrow_to_fp16(embed_labels(labels, lineages))
    ANZ_TEXT_MATRIX.write_bytes(matrix.tobytes())
    print(f"wrote {ANZ_TEXT_MATRIX} ({ANZ_TEXT_MATRIX.stat().st_size / 1e6:.2f} MB)")

    caution = caution_genera()
    kinds = [label_kind(name, caution) for name in labels]
    literals, spread = label_literals(labels, kinds)
    ANZ_LABELS_TS.write_text(
        "// GENERATED by backend/tools/bioclip_anz.py --stage text-matrix\n"
        "// DO NOT EDIT. Row order is index-aligned with\n"
        "// src/assets/bioclip_text_embeddings_anz.f16.bin. No name here is in\n"
        "// bioclip-labels.ts: the two lists are read one after the other.\n\n"
        "import type { BioclipLabel } from './bioclip-labels';\n\n"
        + literals
        + f"export const BIOCLIP_LABELS_ANZ: BioclipLabel[] = [{spread}];\n",
        encoding="utf-8",
    )
    print(f"wrote {ANZ_LABELS_TS} ({ {k: kinds.count(k) for k in sorted(set(kinds))} })")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--stage", choices=["names", "text-matrix"], required=True)
    {"names": stage_names, "text-matrix": stage_text_matrix}[ap.parse_args().stage]()

#!/usr/bin/env python3
"""Which picking rules hold where: src/data/picking-regions.json.

The map's area panel shows the rules of the place it is about (src/lib/picking-rules.ts). This
draws every region of src/data/picking-rules.json on a fine grid, from Natural Earth's outlines
(public domain), so the page only has to look a point up. Each row of a grid is a list of runs:
region, number of cells, region, number of cells; -1 is no region. A strip of sea along the
coast belongs to the land next to it, because a map cell on the shore can have its middle in
the water.

Run it after adding a region to picking-rules.json, and commit the JSON:

    python scripts/build_picking_regions.py [--ne-cache DIR]
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np
import shapely
from scipy import ndimage
from shapely.geometry import shape

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend" / "tools"))
from build_season_atlas import APP, load_regions, natural_earth  # noqa: E402

RULES = ROOT / "src" / "data" / "picking-rules.json"
OUT = ROOT / "src" / "data" / "picking-regions.json"
STEP = 0.05  # degrees; the forecast's points are 0.1 apart
OTHER = -2
SHORE = 3  # cells of sea that go with the nearest land
# west, south, east, north
FRAMES = {"EU": (-25, 33, 46, 72), "US": (-125, 24, -66, 50), "ANZ": (112, -48, 179, -10), "RU": (19, 41, 180, 78)}

# How Natural Earth names the parts of the countries whose rules differ inside.
SPAIN = {"Andalucía": "andalucia", "Aragón": "aragon", "Asturias": "asturias", "Islas Baleares": "baleares",
         "Canary Is.": "canarias", "Cantabria": "cantabria", "Castilla-La Mancha": "castilla-la-mancha",
         "Castilla y León": "castilla-y-leon", "Cataluña": "cataluna", "Extremadura": "extremadura",
         "Galicia": "galicia", "La Rioja": "la-rioja", "Madrid": "madrid", "Murcia": "murcia",
         "Foral de Navarra": "navarra", "País Vasco": "pais-vasco", "Valenciana": "valencia"}
ITALY = {"Abruzzo": "abruzzo", "Apulia": "puglia", "Basilicata": "basilicata", "Calabria": "calabria",
         "Campania": "campania", "Emilia-Romagna": "emilia-romagna", "Friuli-Venezia Giulia": "friuli-venezia-giulia",
         "Lazio": "lazio", "Liguria": "liguria", "Lombardia": "lombardia", "Marche": "marche", "Molise": "molise",
         "Piemonte": "piemonte", "Sardegna": "sardegna", "Sicily": "sicilia", "Toscana": "toscana",
         "Umbria": "umbria", "Valle d'Aosta": "valle-daosta", "Veneto": "veneto"}
SWISS = {"ZH": "zurich", "BE": "bern", "LU": "lucerne", "UR": "uri", "SZ": "schwyz", "OW": "obwalden",
         "NW": "nidwalden", "GL": "glarus", "ZG": "zug", "FR": "fribourg", "SO": "solothurn", "BS": "basel-stadt",
         "BL": "basel-landschaft", "SH": "schaffhausen", "AR": "appenzell-ausserrhoden",
         "AI": "appenzell-innerrhoden", "SG": "st-gallen", "GR": "graubunden", "AG": "aargau", "TG": "thurgau",
         "TI": "ticino", "VD": "vaud", "VS": "valais", "NE": "neuchatel", "GE": "geneva", "JU": "jura"}
AUSTRIA = {"1": "burgenland", "2": "carinthia", "3": "lower-austria", "4": "upper-austria", "5": "salzburg",
           "6": "styria", "7": "tyrol", "8": "vorarlberg", "9": "vienna"}
FRANCE = {"01": "ain", "07": "ardeche", "14": "calvados", "25": "doubs", "39": "jura", "48": "lozere", "50": "manche",
          "61": "orne", "68": "haut-rhin", "70": "haute-saone", "72": "sarthe", "73": "savoie", "74": "haute-savoie",
          "88": "vosges", "90": "territoire-de-belfort"}
BELGIUM = {"Flemish": "flanders", "Walloon": "wallonia", "Capital Region": "brussels"}
BRITAIN = {"England": "england", "Scotland": "scotland", "Wales": "wales", "Northern Ireland": "northern-ireland"}
BOSNIA = {"Federacija Bosna i Hercegovina": "federation", "Repuplika Srpska": "srpska"}


def region_of(p, countries):
    """The rule region a Natural Earth province belongs to, or None."""
    country, iso = p["adm0_a3"], p["iso_3166_2"] or ""
    if country == "ESP":
        return "es-" + SPAIN[p["region"]] if p["region"] in SPAIN else None
    if country == "ITA":
        return {"IT-BZ": "it-bolzano", "IT-TN": "it-trento"}.get(iso) or "it-" + ITALY[p["region"]]
    if country == "CHE":
        return "ch-" + SWISS[iso[3:]]
    if country == "AUT":
        return "at-" + AUSTRIA[iso[3:]]
    if country == "BEL":
        return "be-" + BELGIUM[p["region"]]
    if country == "GBR":
        return "gb-" + BRITAIN[p["geonunit"]]
    if country == "BIH" and p["region"] in BOSNIA:
        return "ba-" + BOSNIA[p["region"]]
    if country == "FRA" and iso[3:] in FRANCE:
        return "fr-" + FRANCE[iso[3:]]
    if country == "RUS" and not iso.startswith("RU-"):
        return None  # Crimea, which the forecast leaves out
    return countries.get(iso) or countries.get(p["iso_a2"]) or countries.get(p["admin"])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ne-cache", type=Path, default=APP / "data_tools" / "natural_earth")
    args = ap.parse_args()
    ids = list(json.loads(RULES.read_text())["regions"])
    # The season atlas's own ids, by ISO code; by name for Kosovo, which has no code there.
    countries = {key: r["id"] for r in load_regions(args.ne_cache) for key in (r["iso"], r["name"]) if key != "-99"}
    parts = [(region_of(f["properties"], countries), shape(f["geometry"]))
             for f in natural_earth("ne_10m_admin_1_states_provinces", args.ne_cache) if f["geometry"]]
    # Land without a rule (San Marino, Crimea) is OTHER, so its neighbour's coast strip skips it.
    parts = [(ids.index(region) if region in ids else OTHER, geom) for region, geom in parts]
    missing = set(ids) - {ids[k] for k, _ in parts if k != OTHER}
    assert not missing, f"no outline for {sorted(missing)}"

    grids, drawn = [], set()
    for west, south, east, north in FRAMES.values():
        lon = np.arange(west + STEP / 2, east, STEP)
        lat = np.arange(north - STEP / 2, south, -STEP)
        lon2, lat2 = np.meshgrid(lon, lat)
        owner = np.full(lon2.shape, -1, np.int16)
        frame = shapely.box(west, south, east, north)
        for k, geom in parts:
            if not geom.intersects(frame):
                continue
            x0, y0, x1, y1 = geom.bounds
            rows = slice(max(0, int((north - y1) / STEP) - 1), max(0, int((north - y0) / STEP) + 2))
            cols = slice(max(0, int((x0 - west) / STEP) - 1), max(0, int((x1 - west) / STEP) + 2))
            if not owner[rows, cols].size:
                continue
            shapely.prepare(geom)
            owner[rows, cols][shapely.contains_xy(geom, lon2[rows, cols], lat2[rows, cols])] = k
        away, near = ndimage.distance_transform_edt(owner == -1, return_indices=True)
        owner = np.where(away <= SHORE, owner[tuple(near)], owner)
        owner[owner == OTHER] = -1
        drawn |= set(np.unique(owner)) - {-1}
        rows = []
        for row in owner:
            at = np.flatnonzero(np.diff(row, prepend=-9))
            runs = np.stack([row[at], np.diff(at, append=len(row))], 1).ravel().tolist()
            rows.append(runs[:-2] if runs[-2] == -1 else runs)
        grids.append({"west": west, "north": north, "rows": rows})
    assert len(drawn) == len(ids), f"too small for the grid: {[ids[k] for k in set(range(len(ids))) - drawn]}"
    OUT.write_text(json.dumps({"step": STEP, "ids": ids, "grids": grids}, separators=(",", ":")) + "\n")
    print(f"{OUT.name}: {len(ids)} regions, {OUT.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main()

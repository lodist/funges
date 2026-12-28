#!/usr/bin/env python3
"""The Data page's regions as real shapes: src/data/zone-shapes.json.

Each region is a list of countries (Europe, New Zealand) or states (US, Australia, Russia), merged
into one outline from Natural Earth. generate_data.py puts every weather cell in the shape
that holds it, and the page ships the same file, so what the map outlines is what the figures
average.

Where the forecast covers only part of a country (Australia's outback has no cells), the shape
stops with the cells: borders are kept where at least FULL_SHARE of the land has them.

Run it after changing ZONES or when a region's coverage grows, and commit the JSON:

    python scripts/build_zone_shapes.py --parquets DIR   # DIR/NE.parquet, SE.parquet, ...
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq
import shapely
from shapely.geometry import box, mapping, shape
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend" / "tools"))
from build_season_atlas import natural_earth  # noqa: E402

OUT = ROOT / "src" / "data" / "zone-shapes.json"
BIN_DEG = 0.25  # generate_data.py's weather cells
FULL_SHARE = 0.8  # below this much of its land covered, a country is cut to its cells
SIMPLIFY = 0.02  # degrees; the map draws about 0.05 a pixel
SIMPLIFY_BY_REGION = {"RU": 0.06}  # drawn three times as small: 160 degrees across
MIN_COVERED = 3  # square degrees of cells together that make a part of a cut region
MIN_ISLAND = 0.02  # square degrees; a smaller islet is a speck on the map, not an outline

# Europe and New Zealand by ISO country code, the US, Australia and Russia by ISO state code. Each country
# and state goes with the weather file that covers it: Germany and Poland are in the southern
# European file, Tennessee in the western US one. Listed under the other, a region would average
# the few cells that spill over the border.
ZONES: dict[str, dict[str, tuple[str, list[str]]]] = {
    "NE": {
        "iceland": ("Iceland", ["IS"]),
        "british_isles": ("British Isles", ["GB", "IE", "IM"]),
        "north_sea_coast": ("North Sea Coast", ["NL", "BE", "LU", "DK"]),
        "scandinavia": ("Scandinavia", ["NO", "SE"]),
        "finland_baltics": ("Finland & Baltics", ["FI", "AX", "EE", "LV", "LT"]),
    },
    "SE": {
        "iberia": ("Iberia", ["ES", "PT", "AD"]),
        "alps_austria": ("Alps & Austria", ["CH", "LI", "AT", "SI"]),
        "france": ("France", ["FR", "MC"]),
        "balkans": ("Balkans", ["HR", "BA", "RS", "ME", "XK", "MK", "AL", "GR", "BG", "RO"]),
        "central_europe": ("Central Europe", ["DE", "PL", "CZ", "SK", "HU"]),
        "italy": ("Italy", ["IT", "SM", "VA"]),
        "turkey": ("Turkey", ["TR"]),
    },
    "USE": {
        "northeast": ("Northeast", ["US-ME", "US-NH", "US-VT", "US-MA", "US-RI", "US-CT", "US-NY", "US-NJ",
                                    "US-PA", "US-DE", "US-MD", "US-DC"]),
        "appalachians": ("Appalachians", ["US-WV", "US-VA", "US-NC"]),
        "great_lakes": ("Great Lakes", ["US-MN", "US-WI", "US-MI", "US-IA", "US-IL", "US-IN", "US-OH"]),
        "deep_south": ("Deep South", ["US-SC", "US-GA", "US-FL", "US-AL", "US-MS", "US-LA"]),
        "texas": ("Texas", ["US-TX"]),
    },
    "USW": {
        "pacific_nw": ("Pacific NW", ["US-WA", "US-OR"]),
        "california": ("California", ["US-CA"]),
        "rockies": ("Rockies", ["US-ID", "US-MT", "US-WY", "US-UT", "US-CO"]),
        "great_plains": ("Great Plains", ["US-ND", "US-SD", "US-NE", "US-KS", "US-OK"]),
        "desert_sw": ("Desert SW", ["US-NV", "US-AZ", "US-NM"]),
        "mid_south": ("Mid-South", ["US-MO", "US-AR", "US-TN", "US-KY"]),
    },
    "ANZ": {
        "western_australia": ("Western Australia", ["AU-WA"]),
        "south_australia": ("South Australia", ["AU-SA"]),
        "victoria": ("Victoria", ["AU-VIC"]),
        "new_south_wales": ("New South Wales", ["AU-NSW", "AU-ACT"]),
        "south_east_queensland": ("Southeast Queensland", ["AU-QLD"]),
        "north_queensland": ("North Queensland", ["AU-QLD"]),
        "tasmania": ("Tasmania", ["AU-TAS"]),
        "north_island": ("North Island", ["NZ"]),
        "south_island": ("South Island", ["NZ"]),
    },
    # Where hardly anyone lives has no region: the Nenets and Yamal tundra, Taymyr, Magadan, Chukotka.
    "RU": {
        "kaliningrad": ("Kaliningrad", ["RU-KGD"]),
        "northwest_russia": ("Northwest Russia", ["RU-SPE", "RU-LEN", "RU-NGR", "RU-PSK", "RU-VLG"]),
        "russian_north": ("Russian North", ["RU-MUR", "RU-KR", "RU-ARK", "RU-KO"]),
        "central_russia": ("Central Russia", ["RU-MOW", "RU-MOS", "RU-BRY", "RU-VLA", "RU-IVA", "RU-KLU", "RU-KOS",
                                              "RU-ORL", "RU-RYA", "RU-SMO", "RU-TVE", "RU-TUL", "RU-YAR"]),
        "black_earth": ("Black Earth", ["RU-BEL", "RU-KRS", "RU-LIP", "RU-TAM", "RU-VOR"]),
        "south_russia": ("South Russia", ["RU-KDA", "RU-AD", "RU-ROS"]),
        "north_caucasus": ("North Caucasus", ["RU-STA", "RU-KC", "RU-KB", "RU-SE", "RU-IN", "RU-CE", "RU-DA"]),
        "lower_volga": ("Lower Volga", ["RU-SAR", "RU-VGG", "RU-AST", "RU-KL"]),
        "middle_volga": ("Middle Volga", ["RU-NIZ", "RU-KIR", "RU-ME", "RU-CU", "RU-MO", "RU-TA", "RU-ULY", "RU-PNZ",
                                          "RU-SAM"]),
        "urals": ("Urals", ["RU-PER", "RU-UD", "RU-SVE", "RU-CHE", "RU-KGN", "RU-BA", "RU-ORE"]),
        "west_siberia": ("West Siberia", ["RU-TYU", "RU-KHM", "RU-OMS", "RU-TOM", "RU-NVS", "RU-KEM"]),
        "altai": ("Altai", ["RU-ALT", "RU-AL"]),
        "east_siberia": ("East Siberia", ["RU-KYA", "RU-KK", "RU-TY", "RU-IRK", "RU-BU", "RU-ZAB"]),
        "yakutia": ("Yakutia", ["RU-SA"]),
        "far_east": ("Far East", ["RU-AMU", "RU-YEV", "RU-KHA", "RU-PRI"]),
        "sakhalin": ("Sakhalin", ["RU-SAK"]),
        "kamchatka": ("Kamchatka", ["RU-KAM"]),
    },
}
# The halves of a state or country two regions share: (lon min, lat min, lon max, lat max).
CUTS = {
    "south_east_queensland": (137, -30, 156, -23.5),
    "north_queensland": (137, -23.5, 156, -9),
    # Cook Strait runs diagonally: Wellington is east of 174.5, the Sounds west of it.
    "north_island": [(174.5, -42, 179.5, -33), (172, -40.4, 179.5, -33)],
    "south_island": [(165, -48, 174.5, -40.4), (173, -48, 175, -41.7)],
    # South of the tundra: Taymyr and Yakutia's Arctic coast would outweigh where people live.
    "east_siberia": (80, 49, 125, 66),
    "yakutia": (100, 50, 165, 66),
}
# Names set by hand, where a zone's middle is too near its neighbour's name: (lon, lat).
LABELS_AT = {"british_isles": (-3.3, 55.3), "north_sea_coast": (5.4, 51.3), "italy": (12.7, 42.6)}
# What the shapes leave out although the file has cells: the far-off islands.
FRAMES = {"NE": (-25, 45, 33, 72), "SE": (-10, 33.5, 46, 55.5), "USE": (-107, 24, -66, 50),
          "USW": (-125, 24, -81, 50), "ANZ": (112, -48, 179, -10), "RU": (19, 41, 180, 82)}


def load_members(cache):
    """{ISO code: outline} for every country, US and Australian state and Russian region."""
    members = {f["properties"]["ISO_A2_EH"]: shape(f["geometry"])
               for f in natural_earth("ne_50m_admin_0_countries", cache)}
    for f in natural_earth("ne_50m_admin_1_states_provinces", cache):
        if f["properties"]["adm0_a3"] in ("USA", "AUS", "RUS"):
            members[f["properties"]["iso_3166_2"]] = shape(f["geometry"])
    # Kosovo has no ISO code of its own there.
    for f in natural_earth("ne_50m_admin_0_countries", cache):
        if f["properties"]["NAME_EN"] == "Kosovo":
            members["XK"] = shape(f["geometry"])
    return members


def coverage(parquet):
    """Every 0.25 degree cell the weather file has, as (lat, lon) indices."""
    cells = set()
    for batch in pq.ParquetFile(parquet).iter_batches(1_000_000, columns=["Latitude", "Longitude"]):
        lat, lon = (np.floor(batch.column(i).to_numpy() / BIN_DEG).astype(int) for i in (0, 1))
        cells.update(zip(lat.tolist(), lon.tolist()))
    return cells


def zone_shape(geoms, cut, frame, cells, simplify=SIMPLIFY):
    """The members merged, cut to the zone's part and to the land the cells cover."""
    land = unary_union([g.buffer(0.01) for g in geoms]).buffer(-0.01).intersection(box(*frame))
    if cut:
        cuts = cut if isinstance(cut, list) else [cut]
        land = land.intersection(unary_union([box(*c) for c in cuts]))
    mine = np.array([c for c in cells if land.distance(shapely.Point((c[1] + .5) * BIN_DEG, (c[0] + .5) * BIN_DEG)) < .2])
    if not len(mine):
        raise SystemExit("a zone holds no weather cells: check ZONES")
    lon, lat = mine[:, 1] * BIN_DEG, mine[:, 0] * BIN_DEG
    covered = unary_union(shapely.box(lon, lat, lon + BIN_DEG, lat + BIN_DEG))
    share = covered.intersection(land).area / land.area
    if share < FULL_SHARE:
        # Closed over the gaps between cells, then rounded: an edge drawn by hand, not a staircase.
        # A lone outback town is not a region: its few cells are left out.
        rounded_off = covered.buffer(0.9).buffer(-0.8).buffer(0.25)
        land = land.intersection(unary_union([p for p in getattr(rounded_off, "geoms", [rounded_off])
                                              if p.area >= MIN_COVERED]))
    parts = [p for p in getattr(land, "geoms", [land]) if p.geom_type == "Polygon"]
    largest = max(p.area for p in parts)
    parts = [shapely.Polygon(p.exterior) for p in parts if p.area >= min(MIN_ISLAND, largest)]
    return unary_union(parts).simplify(simplify, preserve_topology=True), share


def label_point(geom):
    """Where the zone's name goes: the middle of its largest part's widest spot."""
    largest = max(getattr(geom, "geoms", [geom]), key=lambda p: p.area)
    point = shapely.maximum_inscribed_circle(largest, tolerance=0.05).coords[0]
    return [round(point[0], 2), round(point[1], 2)]


def rounded(coords):
    return [rounded(c) for c in coords] if isinstance(coords[0], (list, tuple)) else [round(v, 2) for v in coords]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--parquets", type=Path, required=True, help="folder with NE.parquet, SE.parquet, ...")
    ap.add_argument("--ne-cache", type=Path, default=ROOT.parent / "data_tools" / "natural_earth")
    ap.add_argument("--regions", default=",".join(ZONES), help="only these; the others keep their shapes")
    args = ap.parse_args()
    members = load_members(args.ne_cache)
    out = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}
    for region in args.regions.split(","):
        cells = coverage(args.parquets / f"{region}.parquet")
        out[region] = {}
        for zone, (label, codes) in ZONES[region].items():
            geom, share = zone_shape([members[c] for c in codes], CUTS.get(zone), FRAMES[region], cells,
                                     SIMPLIFY_BY_REGION.get(region, SIMPLIFY))
            geometry = mapping(geom)
            out[region][zone] = {"label": label, "at": LABELS_AT.get(zone) or label_point(geom), "geometry": {
                "type": geometry["type"], "coordinates": rounded(geometry["coordinates"])}}
            print(f"{region} {zone:24} {share:5.0%} covered, {shapely.get_num_coordinates(geom)} points")
    ordered = {region: out[region] for region in ZONES if region in out}
    OUT.write_text(json.dumps(ordered, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    print(f"wrote {OUT} ({OUT.stat().st_size / 1e3:.0f} KB)")


if __name__ == "__main__":
    main()

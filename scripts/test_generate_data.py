"""Self-check for the spread and hotspot logic in generate_data.py.

Run: python scripts/test_generate_data.py
"""

from pathlib import Path
from tempfile import TemporaryDirectory

import pandas as pd

from generate_data import (
    REGION_LABELS,
    REGION_URLS,
    aggregate_region,
    assign_zones,
    build_zones_geo,
    load_zone_shapes,
    window_spread,
)

TODAY = pd.Timestamp("2026-09-24")


class FakePlaces:
    def places_in(self, cells, zone_cells=None, limit=2):
        return [{"name": "Testville", "de": "Teststadt"}]


def _cells(rain_on: dict[tuple[int, int], dict[int, float]], days: int = 14) -> pd.DataFrame:
    """10x10 zone; ``rain_on[cell][days_ago] = mm``, dry everywhere else."""
    index, rain = [], []
    for ago in range(days):
        for lat in range(10):
            for lon in range(10):
                index.append((TODAY - pd.Timedelta(days=ago), lat, lon))
                rain.append(rain_on.get((lat, lon), {}).get(ago, 0.0))
    idx = pd.MultiIndex.from_tuples(index, names=["Date", "blat", "blon"])
    return pd.DataFrame({"precip_mm": rain, "temp_avg": 20.0}, index=idx)


# A storm 8-9 days ago over the two eastern columns, dry since: a local
# hotspot with the rain-then-dry flush pattern, while the median stays 0.
storm = {(lat, lon): {8: 30.0, 9: 30.0} for lat in range(10) for lon in (8, 9)}
spread = window_spread(_cells(storm), TODAY)["14"]
assert spread["rain_p50"] == 0.0, spread
(spot,) = spread["hotspots"]
assert spot["rain_mm"] == 60.0 and spot["rain_high"] == 60.0, spot
assert spot["peak_date"] == "2026-09-15", spot  # 9 days ago, the first max
assert spot["flush"] is True, spot
assert spot["dir"] == "e" and "places" not in spot, spot  # no names: compass

# The storm is outside the 7-day window, and hotspots stop at 30 days.
assert window_spread(_cells(storm), TODAY)["7"]["hotspots"] == []

# With a place index the hotspot is named instead of given a direction.
named = window_spread(_cells(storm), TODAY, FakePlaces())["14"]["hotspots"][0]
assert named["places"] == [{"name": "Testville", "de": "Teststadt"}] and "dir" not in named

# A lone wet cell is a downpour, not an area.
lone = {(5, 5): {2: 80.0}}
assert window_spread(_cells(lone), TODAY)["14"]["hotspots"] == []

# Uniform rain has no hotspot.
uniform = {(lat, lon): {3: 20.0} for lat in range(10) for lon in range(10)}
assert window_spread(_cells(uniform), TODAY)["14"]["hotspots"] == []

# Every region read has its label and its zones.
ZONES = load_zone_shapes()
assert REGION_URLS.keys() == REGION_LABELS.keys() == ZONES.keys()


def _zone_of(region: str, lon: float, lat: float):
    return assign_zones(
        pd.DataFrame({"Longitude": [lon], "Latitude": [lat]}), ZONES[region]
    ).iloc[0]


# A town lands in the zone whose country or state it is in, in the file that
# holds its weather.
for region, lon, lat, zone in [
    ("SE", 13.40, 52.52, "central_europe"),  # Berlin
    ("SE", 21.01, 52.23, "central_europe"),  # Warsaw
    ("SE", 14.42, 50.09, "central_europe"),  # Prague
    ("SE", 7.45, 46.95, "alps_austria"),  # Bern
    ("SE", 9.19, 45.46, "italy"),  # Milan
    ("SE", 9.08, 45.79, "italy"),  # Como, 5 km from Switzerland
    ("SE", 7.61, 43.80, "italy"),  # Ventimiglia, 6 km from France
    ("NE", 13.00, 55.60, "scandinavia"),  # Malmo
    ("NE", 12.57, 55.68, "north_sea_coast"),  # Copenhagen, across the Sound
    ("NE", 4.90, 52.37, "north_sea_coast"),  # Amsterdam
    ("USW", -86.78, 36.16, "mid_south"),  # Nashville
    ("USE", -78.64, 35.78, "appalachians"),  # Raleigh
    ("ANZ", 174.78, -41.29, "north_island"),  # Wellington
    ("ANZ", 173.28, -41.27, "south_island"),  # Nelson
    ("ANZ", 140.78, -37.83, "south_australia"),  # Mount Gambier
    ("ANZ", 149.75, -37.56, "victoria"),  # Mallacoota
    ("ANZ", 153.40, -28.00, "south_east_queensland"),  # Gold Coast
    ("ANZ", 153.60, -28.65, "new_south_wales"),  # Byron Bay
    ("ANZ", 145.77, -16.92, "north_queensland"),  # Cairns
    ("ANZ", 143.87, -39.93, "tasmania"),  # King Island
    ("RU", 37.62, 55.75, "central_russia"),  # Moscow
    ("RU", 30.31, 59.94, "northwest_russia"),  # St Petersburg
    ("RU", 20.51, 54.71, "kaliningrad"),
    ("RU", 39.20, 51.67, "black_earth"),  # Voronezh
    ("RU", 44.51, 48.71, "lower_volga"),  # Volgograd
    ("RU", 39.72, 47.23, "south_russia"),  # Rostov-on-Don
    ("RU", 43.61, 43.49, "north_caucasus"),  # Nalchik
    ("RU", 33.08, 68.97, "russian_north"),  # Murmansk
    ("RU", 46.03, 51.53, "lower_volga"),  # Saratov
    ("RU", 49.12, 55.79, "middle_volga"),  # Kazan
    ("RU", 60.60, 56.84, "urals"),  # Yekaterinburg
    ("RU", 82.93, 55.03, "west_siberia"),  # Novosibirsk
    ("RU", 83.78, 53.35, "altai"),  # Barnaul
    ("RU", 104.28, 52.29, "east_siberia"),  # Irkutsk
    ("RU", 129.73, 62.03, "yakutia"),  # Yakutsk
    ("RU", 131.89, 43.12, "far_east"),  # Vladivostok
    ("RU", 142.73, 46.96, "sakhalin"),  # Yuzhno-Sakhalinsk
    ("RU", 158.65, 53.02, "kamchatka"),  # Petropavlovsk-Kamchatsky
    ("RU", 88.20, 69.35, "east_siberia"),  # Norilsk
]:
    assert _zone_of(region, lon, lat) == zone, (lon, lat, zone)

# A harbour cell just off the coast counts to it; the open sea is no zone's.
assert _zone_of("SE", 7.27, 43.66) == "france"  # Nice's bay
assert pd.isna(_zone_of("SE", 5.0, 40.5))
# Where hardly anyone lives in Russia has no zone.
assert pd.isna(_zone_of("RU", 150.8, 59.57))  # Magadan

# The page's shapes: each with its name and where the name goes.
for zones in ZONES.values():
    for feature in build_zones_geo(zones)["features"]:
        assert {"zone", "label", "at"} <= feature["properties"].keys()

# The finished weeks beside the master give the same numbers as one file holding every day, for a
# species they lack too.
def _days(first, last):
    days = pd.date_range(first, last)
    return pd.DataFrame({"Date": days, "Latitude": 45.46, "Longitude": 9.19, "Temperature (C)": 5.0,
                         "TotalPrecipitation_mm": 1.0, "porcini_score": [float(d.day) for d in days],
                         "new_score": [float(d.day) if d.day > 9 else None for d in days]})


month = (pd.Timestamp.now().normalize() - pd.Timedelta(days=60)).replace(day=1)
first = month + pd.Timedelta(days=(7 - month.weekday()) % 7)  # its first Monday
with TemporaryDirectory() as folder:
    whole, master = Path(folder) / "whole.parquet", Path(folder) / "master.parquet"
    days = _days(first, first + pd.Timedelta(days=20))
    days["new_score"] = days["new_score"].where(days["Date"] >= first + pd.Timedelta(days=7))
    days.to_parquet(whole)
    days[14:].to_parquet(master)
    (Path(folder) / "master").mkdir()
    for start in (0, 7):
        week = days[start:start + 7]
        week = week.dropna(axis=1, how="all")
        week.to_parquet(Path(folder) / "master" / f"{week['Date'].iloc[0]:%Y-%m-%d}.parquet")
    one, split = (aggregate_region(path, ZONES["SE"], places=FakePlaces()) for path in (whole, master))
    assert len(one[0]) == 2 * 21 and one == split  # Italy and the whole region

print("ok")

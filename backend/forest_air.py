"""Each day's mean air at each place's forest, for the cold floor (forecast_pipeline.cold_factor).

WeatherAPI gives one temperature series to a patch of places that can stand a thousand metres apart, so
a mild week on a lake shore reached the slopes above it. The hourly models give every place air of its
own, over their own smoothed ground (hourly_weather's ground_m). Here it moves from that ground to the
mean height of the place's forest, at the rate the same day's air changes with height over the model's
cells within RADIUS_KM: a constant 0.65 °C per 100 m is further off in a winter of cold valleys than no
lift at all (funges-lab/qa/cold-floor-air-2026-12-15).

nightly() runs after the night's hourly weather and keeps the days in HOURLY_WEATHER_DIR/<REGION>/
forest_air.parquet, a row per place and a column per day, the forecast's days too. The next night's
scoring reads week(): never waiting for a download, at the price of a forecast one night older.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
import pyarrow.parquet as pq

import hourly_weather
import huerta
import r2
from bloom import LAPSE

# lat, lon and forest_m of every European place: the mean height of its cell's forested ground, or of
# the cell where it has none (data_tools/build_forest_heights.py).
HEIGHTS = r2.GENERATED / "forest_heights_EU.parquet"
REGIONS = ("SE", "NE")
RADIUS_KM = 25
# What the rate leans on where the cells around hardly differ in height: LAPSE, with the weight of
# 5 cells 200 m off the mean.
PRIOR = 5 * 200.0 ** 2
RATES = (-0.0098, 0.005)  # °C a metre: from dry air's to a strong inversion's
KEEP_DAYS = 400           # scoring reads the last two weeks; a replay (scripts/qa_replay.py), the past year
WEEK, MIN_DAYS = 7, 5     # days before a date its mean takes, and how many of them it needs


def _path(region):
    return hourly_weather.OUT_DIR / region / "forest_air.parquet"


def _keys(lat, lon):
    return pd.MultiIndex.from_arrays([np.round(np.asarray(lat, float), 4), np.round(np.asarray(lon, float), 4)])


def forest_heights(lat, lon):
    """Each place's forest height (m), NaN for a place HEIGHTS does not list."""
    table = pd.read_parquet(r2.generated(HEIGHTS))
    listed = pd.Series(table["forest_m"].to_numpy(float), index=_keys(table["lat"], table["lon"]))
    return listed[~listed.index.duplicated()].reindex(_keys(lat, lon)).to_numpy()


def to_forest(air, ground, forest, lat, lon):
    """`air` (place x day) moved from `ground` (place x day) to `forest` (place); NaN where either height or
    the air is unknown."""
    from scipy.sparse import csr_matrix, identity
    from scipy.spatial import cKDTree
    la, lo = np.radians(np.asarray(lat, float)), np.radians(np.asarray(lon, float))
    xyz = 6371 * np.column_stack([np.cos(la) * np.cos(lo), np.cos(la) * np.sin(lo), np.sin(la)])
    i, j = cKDTree(xyz).query_pairs(RADIUS_KM, output_type="ndarray").T
    n = len(xyz)
    near = csr_matrix((np.ones(2 * len(i)), (np.r_[i, j], np.r_[j, i])), shape=(n, n)) + identity(n)
    known = np.isfinite(air) & np.isfinite(ground)
    t, z = np.where(known, air, 0.0), np.where(known, ground, 0.0)
    count = np.maximum(near @ known.astype(float), 1)
    sum_t, sum_z = near @ t, near @ z
    rate = ((near @ (z * t) - sum_z * sum_t / count - LAPSE * PRIOR)
            / (near @ (z * z) - sum_z ** 2 / count + PRIOR))
    return np.where(known, air, np.nan) + np.clip(rate, *RATES) * (np.asarray(forest, float)[:, None] - ground)


def nightly(region, forecast):
    """The days `forecast` (hourly_weather.run's hours) completes, added to the region's kept ones. Returns how
    many days it wrote; None for a region whose cold floor reads the stored temperature."""
    if region not in REGIONS:
        return None
    columns = ("time", "lat", "lon", "t2m_c", "ground_m")
    # The run's first day began before the run: its earlier hours are in the past.
    began = huerta._past_hours(region, f"{forecast['time'].min() - hourly_weather.HOUR:%Y-%m-%d}", columns=columns)
    hours = forecast[list(columns)] if began is None else pd.concat([began, forecast[list(columns)]], ignore_index=True)
    air, ground = (huerta.day_means(hours, "mean", column) for column in ("t2m_c", "ground_m"))
    del hours, began
    days = [day for day in air if air[day].notna().any()]
    air, ground = air[days], ground[days].reindex(air.index)
    lat, lon = (air.index.get_level_values(k).to_numpy(float) for k in (0, 1))
    tonight = pd.DataFrame(to_forest(air.to_numpy(float), ground.to_numpy(float), forest_heights(lat, lon), lat, lon),
                           columns=days, index=_keys(lat, lon))
    store = _path(region)
    if store.exists():
        kept = pd.read_parquet(store)
        kept.index = _keys(kept.pop("lat"), kept.pop("lon"))
        # A day tonight does not complete keeps what an earlier night knew of it.
        tonight = tonight.combine_first(kept)
    tonight = tonight[sorted(tonight)[-KEEP_DAYS:]].round(1).astype(np.float32)
    tonight.index.names = ["lat", "lon"]
    store.parent.mkdir(parents=True, exist_ok=True)
    hourly_weather._write(tonight.reset_index(), store)
    return len(days)


def week(region, rows):
    """Per row (Latitude, Longitude, Date), the mean of the WEEK days before its date at its place's forest;
    NaN where fewer than MIN_DAYS of them are kept."""
    out = np.full(len(rows), np.nan)
    path = _path(region)
    if not path.exists() or not len(rows):
        return out
    dates, day = pd.DatetimeIndex(pd.to_datetime(rows["Date"])).normalize(), pd.Timedelta(days=1)
    days = pd.date_range(dates.min() - WEEK * day, dates.max() - day)
    kept = set(pq.read_schema(path).names)
    air = pd.read_parquet(path, columns=["lat", "lon", *(d for d in days.strftime("%Y-%m-%d") if d in kept)])
    place = _keys(air.pop("lat"), air.pop("lon")).get_indexer(_keys(rows["Latitude"], rows["Longitude"]))
    weeks = air.reindex(columns=days.strftime("%Y-%m-%d")).T.rolling(WEEK, min_periods=MIN_DAYS).mean().to_numpy()
    known = place >= 0
    out[known] = weeks[days.get_indexer(dates - day)[known], place[known]]
    return out

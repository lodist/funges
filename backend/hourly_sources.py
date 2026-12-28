"""The free model runs hourly_weather reads, and which of their fields it takes.

Europe: DWD's ICON-EU (its native triangular cells, about 6.5 km; hourly to 78 h, then 3-hourly
to 120 h) and, beyond it, ECMWF's IFS (0.25°; 3-hourly to 144 h, then 6-hourly), from ECMWF's own
server or its AWS mirror. Australia/New Zealand: ECMWF's IFS alone (it is global). US: NOAA's National Blend of Models (2.5 km), the
01/07/13/19z runs, whose rain is hourly all the way out and the rest hourly to 48 h, then
3-hourly. Probed 15-16 Oct 2026: funges-lab/superpowers/plans/2026-10-16-hourly-weather.md.
DWD took its regular-grid ICON-EU files away on 3 Dec 2026; the new server layout (v1) was
probed on 15 Dec 2026.

Each model's temperature is the air over its own smoothed ground, hundreds of metres off the real
one in mountains, so it comes with that ground's height (ground_m); NBM's 2.5 km grid follows the
ground and has none.

ICON-EU and ECMWF pack their fields with CCSDS, which the rasterio wheels cannot unpack;
ecCodes reads all three (hourly_weather.decode).

Credit owed wherever this is shown: "Source: Deutscher Wetterdienst" (CC BY 4.0); "© ECMWF,
CC BY 4.0"; NOAA's NBM is public domain, but no NOAA endorsement may be implied.
"""
from __future__ import annotations

import json
import re
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from typing import Callable

import numpy as np
import requests

K = 273.15
G = 9.80665  # m/s²: ECMWF gives its ground as a geopotential
WORKERS = 8


@dataclass(frozen=True)
class Source:
    name: str
    cycles: tuple    # UTC run hours that reach far enough ahead
    ready: Callable  # (session, run start) -> whether that run is complete
    # (session, run start, last lead hour) -> [(field, url, (first, last byte) or None)];
    # url None for a field no server would list, which read_source counts as failed.
    files: Callable
    vars: dict       # our variable -> (kind, fields, convert); kinds as in hourly_weather.to_hours
    grid: Callable = None   # run start -> the urls of its cells' latitudes and longitudes, if its files list none
    workers: int = WORKERS  # downloads at a time


def answers(session, url):
    """Whether the URL is there; a server still failing after its retries counts as no."""
    try:
        return session.head(url, timeout=30).status_code == 200
    except requests.RequestException:
        return False


def _map(fn, items):
    with ThreadPoolExecutor(WORKERS) as pool:
        return list(pool.map(fn, items))


ICON_EU_URL = ("https://opendata.dwd.de/weather/nwp/v1/m/icon-eu/p/{field}/r/{init:%Y-%m-%dT%H}%3A00/s/"
               "PT{step:03d}H00M.grib2")
ICON_EU_STEPS = (*range(0, 79), *range(81, 121, 3))
ICON_EU_SOIL = "T_SO/lvt1/106/lv1/0.06"   # soil temperature at 6 cm, where seeds sit
ICON_EU_FIELDS = ("T_2M", "TD_2M", "TOT_PREC", "U_10M", "V_10M", "VMAX_10M", "ASWDIR_S", "ASWDIFD_S", "CLCT",
                  ICON_EU_SOIL)


def icon_eu_url(init, field, step):
    return ICON_EU_URL.format(init=init, field=field, step=step)


def icon_eu_steps(field):
    """The steps we read: for gusts every hour, as each is the strongest of its last hour alone."""
    return range(121) if field == "VMAX_10M" else ICON_EU_STEPS


ICON_EU = Source(
    name="icon_eu",
    cycles=(0, 6, 12, 18),  # the 03/09/15/21z runs stop at 51 h
    # DWD keeps about a day of runs and writes a new one over ~45 minutes.
    ready=lambda session, init: all(answers(session, icon_eu_url(init, field, 120)) for field in ICON_EU_FIELDS),
    files=lambda session, init, last: [("HSURF", icon_eu_url(init, "HSURF", 0), None),
                                       *((field, icon_eu_url(init, field, step), None)
                                         for field in ICON_EU_FIELDS
                                         for step in icon_eu_steps(field) if step <= last)],
    vars={
        "t2m_c": ("state", ("T_2M",), lambda t: t - K),
        "ground_m": ("fixed", ("HSURF",), lambda h: h),
        "td2m_c": ("state", ("TD_2M",), lambda t: t - K),
        "precip_mm": ("accum", ("TOT_PREC",), lambda p: p),
        "wind10_kmh": ("state", ("U_10M", "V_10M"), lambda u, v: np.hypot(u, v) * 3.6),
        "gust_kmh": ("state", ("VMAX_10M",), lambda g: g * 3.6),
        "swdown_wm2": ("mean", ("ASWDIR_S", "ASWDIFD_S"), lambda direct, diffuse: direct + diffuse),
        "cloud_pct": ("state", ("CLCT",), lambda c: c),
        "soil_c": ("state", (ICON_EU_SOIL,), lambda t: t - K),
    },
    grid=lambda init: [icon_eu_url(init, field, 0) for field in ("CLAT", "CLON")],
    # ~960 files of 1 MB: 8 at a time took 5-12 minutes, past the region's deadline; 16 took 2-4.5 (15 Dec 2026).
    workers=2 * WORKERS,
)

# ECMWF's own server first: its AWS mirror answered "SlowDown" (HTTP 503) even to single
# requests on the night of 15-16 Oct 2026, when data.ecmwf.int served them.
ECMWF_HOSTS = ("https://data.ecmwf.int/forecasts", "https://ecmwf-forecasts.s3.eu-central-1.amazonaws.com")
ECMWF_STEPS = (*range(0, 145, 3), *range(150, 361, 6))
ECMWF_FIELDS = ("2t", "2d", "tp", "10u", "10v", "10fg", "ssrd", "tcc", "sot", "z")   # z: step 0 alone


def ecmwf_url(host, init, step):
    return f"{host}/{init:%Y%m%d}/{init:%H}z/ifs/0p25/oper/{init:%Y%m%d%H}0000-{step}h-oper-fc"


def ecmwf_messages(index_text):
    """(param, first byte, last byte) of our surface fields in one step's .index, and the top
    soil layer's temperature (sot level 1, 0-7 cm). The 3-hourly steps (to 144 h) carry the
    strongest gust as 10fg3, the 6-hourly ones as 10fg: both are the gust since the last step."""
    out = []
    for line in index_text.splitlines():
        entry = json.loads(line)
        param = "10fg" if entry["param"] == "10fg3" else entry["param"]
        top_soil = entry.get("levtype") == "sol" and entry.get("levelist") == "1"
        if (entry.get("levtype") == "sfc" or top_soil) and param in ECMWF_FIELDS:
            out.append((param, entry["_offset"], entry["_offset"] + entry["_length"] - 1))
    return out


def _ecmwf_files(session, init, last):
    def step_files(step):
        """The step's messages from the first host that serves its index; failed ones if
        no host does."""
        for host in ECMWF_HOSTS:
            url = ecmwf_url(host, init, step)
            try:
                response = session.get(url + ".index", timeout=60)
                response.raise_for_status()
            except requests.RequestException as e:
                print(f"Hourly weather: ECMWF {url}.index failed: {e!r}")
                continue
            return [(param, url + ".grib2", (first, end)) for param, first, end in ecmwf_messages(response.text)]
        return [(param, None, None) for param in ECMWF_FIELDS]
    return [f for files in _map(step_files, [s for s in ECMWF_STEPS if s <= last]) for f in files]


ECMWF = Source(
    name="ecmwf_ifs",
    cycles=(0, 12),  # the 06/18z runs stop at 144 h
    ready=lambda session, init: any(answers(session, ecmwf_url(host, init, 180) + ".index") for host in ECMWF_HOSTS),
    files=_ecmwf_files,
    vars={
        "t2m_c": ("state", ("2t",), lambda t: t - K),
        "ground_m": ("fixed", ("z",), lambda z: z / G),
        "td2m_c": ("state", ("2d",), lambda t: t - K),
        "precip_mm": ("accum", ("tp",), lambda p: p * 1000),      # metres
        "wind10_kmh": ("state", ("10u", "10v"), lambda u, v: np.hypot(u, v) * 3.6),
        "gust_kmh": ("state", ("10fg",), lambda g: g * 3.6),       # the strongest gust since the last step
        "swdown_wm2": ("accum", ("ssrd",), lambda r: r / 3600),    # J/m² -> W/m² over an hour
        "cloud_pct": ("state", ("tcc",), lambda c: c * 100),       # a 0-1 fraction
        "soil_c": ("state", ("sot",), lambda t: t - K),            # 0-7 cm
    },
)

NBM_URL = ("https://noaa-nbm-grib2-pds.s3.amazonaws.com/blend.{init:%Y%m%d}/{init:%H}/core/"
           "blend.t{init:%H}z.core.f{step:03d}.co.grib2")
# A message's .idx text after "d=<run>:". Matched whole: each field also has ensemble-spread,
# probability and percentile messages, and TCDC has four more at cloud layers.
NBM_FIELDS = {
    "TMP": re.compile(r"TMP:2 m above ground:\d+ hour fcst:"),
    "DPT": re.compile(r"DPT:2 m above ground:\d+ hour fcst:"),
    "APCP": re.compile(r"APCP:surface:(\d+)-(\d+) hour acc fcst:"),
    "WIND": re.compile(r"WIND:10 m above ground:\d+ hour fcst:"),
    "GUST": re.compile(r"GUST:10 m above ground:\d+ hour fcst:"),
    "DSWRF": re.compile(r"DSWRF:surface:\d+ hour fcst:"),
    "TCDC": re.compile(r"TCDC:surface:\d+ hour fcst:"),
}


def nbm_messages(idx_text):
    """(field, first byte, last byte or None for the file's end) of our fields in one .idx;
    rain only as its 1-hour total (a 6-hour total sits beside it every 6 h)."""
    lines = [line.split(":", 3) for line in idx_text.splitlines() if line.strip()]
    starts = [int(line[1]) for line in lines]
    out = []
    for k, (_, first, _, text) in enumerate(lines):
        for field, pattern in NBM_FIELDS.items():
            match = pattern.fullmatch(text)
            if match and (field != "APCP" or int(match[2]) - int(match[1]) == 1):
                out.append((field, int(first), starts[k + 1] - 1 if k + 1 < len(lines) else None))
    return out


def _nbm_files(session, init, last):
    def step_files(step):
        """The step's messages; failed ones if its .idx can't be read (these runs have a
        file for every hour, so a missing one is a failure, not the run's end)."""
        url = NBM_URL.format(init=init, step=step)
        try:
            response = session.get(url + ".idx", timeout=60)
            response.raise_for_status()
        except requests.RequestException as e:
            print(f"Hourly weather: NBM {url}.idx failed: {e!r}")
            return [(field, None, None) for field in NBM_FIELDS]
        return [(field, url, (first, end)) for field, first, end in nbm_messages(response.text)]
    return [f for files in _map(step_files, range(1, last + 1)) for f in files]


NBM = Source(
    name="nbm",
    cycles=(1, 7, 13, 19),  # the runs with hourly rain all the way out
    ready=lambda session, init: answers(session, NBM_URL.format(init=init, step=174) + ".idx"),
    files=_nbm_files,
    vars={
        "t2m_c": ("state", ("TMP",), lambda t: t - K),
        "td2m_c": ("state", ("DPT",), lambda t: t - K),
        "precip_mm": ("hourly", ("APCP",), lambda p: p),
        "wind10_kmh": ("state", ("WIND",), lambda w: w * 3.6),
        "gust_kmh": ("state", ("GUST",), lambda g: g * 3.6),
        "swdown_wm2": ("state", ("DSWRF",), lambda r: r),
        "cloud_pct": ("state", ("TCDC",), lambda c: c),
    },
)

SOURCES = {"EU": (ICON_EU, ECMWF), "US": (NBM,), "ANZ": (ECMWF,), "RU": (ICON_EU, ECMWF)}   # ICON-EU ends at 62.5° E

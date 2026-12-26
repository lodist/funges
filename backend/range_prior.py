"""Where a species can grow at all: its observed range and, for mycorrhizal fungi, host trees.

Range priors are built by tools/build_range_priors.py from GBIF observation density:
each species has a 0.1° uint8 grid over its macro region (EU or US); 255 means it
can grow there and 0 means well-observed ground where it is not recorded. A second
grid holds the local evidence (build_range_priors.local_evidence): a record within
~10 km, none after much looking, or too few records to tell. Away from its records a
mushroom or plant is found less often for the same looking, by its fitted `local_records`.

Host cover is built by tools/build_host_cover.py: per host class, the share of the
ground around each 0.05° cell. A species' `hosts` (from its manifest) turn it into
the same kind of 0-1 grid.
"""
from io import BytesIO

import numpy as np

# Host share of the ground around a point that already gives the full score: about
# half a km² of host stands within ~5 km. The maps record the dominant type per
# stand, so a host that is common but rarely dominant (birch under maple/beech)
# shows up as a small share. Against 2026 US sightings, 2% hid 3.2% of B. edulis
# (10%: 4.8%) and still zeroed it in Missouri, Kansas and Georgia.
HOST_FULL_COVER = 0.02
# Cover is stored as uint16: at uint8 a step (0.4%) is a fifth of HOST_FULL_COVER.
COVER_SCALE = 65535


def load_range_priors(raw):
    """npz bytes -> {species: {"lat0", "lon0", "step", "grid", "local"}}; "local" is None in
    a file built before it."""
    with np.load(BytesIO(raw)) as z:
        lat0, lon0, step = float(z["lat0"]), float(z["lon0"]), float(z["step"])
        priors = z["priors"]   # once: each z[...] unpacks the whole array again, and every species kept its copy
        local = z["local"] if "local" in z.files else None
        return {
            str(species): {"lat0": lat0, "lon0": lon0, "step": step, "grid": priors[i],
                           "local": None if local is None else local[i]}
            for i, species in enumerate(z["species"])
        }


def load_host_cover(raw):
    """npz bytes -> {"lat0", "lon0", "step", "mapped", "classes": {host class: uint16 cover grid}}."""
    with np.load(BytesIO(raw)) as z:
        cover = z["cover"]     # once, as in load_range_priors
        return {
            "lat0": float(z["lat0"]), "lon0": float(z["lon0"]), "step": float(z["step"]), "mapped": z["mapped"],
            "classes": {str(name): cover[i] for i, name in enumerate(z["classes"])},
        }


def host_prior(cover, hosts):
    """Grid for one species: 0 with none of its hosts around, 1 from HOST_FULL_COVER up.

    Ground the source map does not reach stays 1: no evidence either way.
    """
    share = sum(cover["classes"][h].astype(float) for h in hosts) / COVER_SCALE
    factor = np.where(cover["mapped"], np.clip(share / HOST_FULL_COVER, 0, 1), 1.0)
    grid = np.rint(factor * 255).astype(np.uint8)
    return {"lat0": cover["lat0"], "lon0": cover["lon0"], "step": cover["step"], "grid": grid}


def grid_values(df, prior):
    """Per-row value in [0, 1]; 1.0 without a grid or outside it (no evidence)."""
    if prior is None:
        return 1.0
    grid = prior["grid"]
    i = np.floor((df["Latitude"].to_numpy(float) - prior["lat0"]) / prior["step"])
    j = np.floor((df["Longitude"].to_numpy(float) - prior["lon0"]) / prior["step"])
    inside = (i >= 0) & (i < grid.shape[0]) & (j >= 0) & (j < grid.shape[1])
    out = np.ones(len(df))
    out[inside] = grid[i[inside].astype(int), j[inside].astype(int)] / 255.0
    return out


def habitat_values(df, params):
    """Per-row learned habitat factor (tools/fit_habitat.py); 1.0 without one, or at a
    location it does not list."""
    habitat = params.get("habitat")
    if habitat is None:
        return 1.0
    position = habitat["index"].get_indexer(df["Location_Id"])
    return np.where(position >= 0, habitat["factor"][np.clip(position, 0, None)], 1.0)


def local_records_values(df, params):
    """Per-row 1 where the species has a GBIF record within ~10 km; else its fitted
    `local_records` (tools/fit_local_records.py): [too few records to tell, none after
    much looking]. 1.0 without a factor, a grid or a cell."""
    factors, prior = params.get("local_records"), params.get("range_prior")
    if factors is None or prior is None or prior.get("local") is None:
        return 1.0
    state = np.rint(grid_values(df, {**prior, "grid": prior["local"]}) * 255)  # 255 off the grid
    return np.select([state == 0, state == 1], factors, 1.0)


def range_prior_for_species(df, params):
    """Range prior times host prior times the learned habitat factor times the local-records
    factor times the soil-pH and climate gates, per row."""
    return (grid_values(df, params.get("range_prior")) * grid_values(df, params.get("host_prior"))
            * habitat_values(df, params) * local_records_values(df, params)
            * ph_gate_values(df, params) * climate_gate_values(df, params))


SOUTH = {"ANZ"}   # summer December-February, autumn March-May


def attach_climate(species_params, region):
    """The ERA5 normals grid on every species with a `climate_gate`. One that cannot load
    leaves the gates open (1.0), as a missing range prior does. South of the equator the
    months are moved by six, so the gate's summer and autumn are the region's own."""
    wanted = [p for p in species_params.values() if "climate_gate" in p]
    if not wanted:
        return
    import era5_normals
    import r2
    try:
        grid = era5_normals.load(region)
    except Exception as error:
        print(f"[warn] ERA5 normals not loaded ({error}); climate gates are open")
        return
    if region in SOUTH:
        grid = {**grid, **{name: np.roll(grid[name], 6, axis=0) for name in ("tmean", "rain")}}
    for p in wanted:
        p["era5_normals"] = grid
    print(f"Climate gate for {len(wanted)} species")
    local = [p for p in wanted if "local_summer_tmean" in p["climate_gate"]]
    if not local:
        return
    try:
        with np.load(r2.generated(era5_normals.GENERATED / f"bloom_normals_{era5_normals.CONTINENT[region]}.npz")) as z:
            normals = {name: z[name] for name in ("lat", "lon", "elev", "t2m")}
    except Exception as error:
        print(f"[warn] normals with their altitude not loaded ({error}); local summer gates are open")
        return
    if region in SOUTH:
        normals["t2m"] = np.roll(normals["t2m"], 6, axis=1)
    for p in local:
        p["local_normals"] = normals


def climate_gate_values(df, params):
    """Per-row 0-1 from the place's ERA5 monthly normals, for a species bound to a climate
    (the Liberty Cap needs cool summers: a gate keeps it off hot lowland ground its range prior
    cannot exclude; too few people log artichokes to rule the frosty north out). `climate_gate`
    maps "summer_tmean" (June-August mean, °C), "winter_tmean" (December-February mean) and
    "autumn_rain" (September-November mean, mm/day) to [value at 0, value at 1], linear
    between: falling when the first is the higher. 1.0 without a gate, a grid or a cell.
    "local_summer_tmean" is the summer mean at the place's own altitude, for a plant that needs
    warmth and grows in valleys (amaranth): a 28 km cell gives an Alpine valley its mountains' summer.
    A southern region's grid comes with its months moved by six (attach_climate)."""
    gate, grid = params.get("climate_gate"), params.get("era5_normals")
    if gate is None or grid is None:
        return 1.0
    from era5_normals import cells
    i, j, inside = cells(grid, df["Latitude"], df["Longitude"])
    normals = {"summer_tmean": grid["tmean"][5:8].mean(axis=0),
               "winter_tmean": grid["tmean"][[11, 0, 1]].mean(axis=0),
               "autumn_rain": grid["rain"][8:11].mean(axis=0)}
    out = np.ones(len(df))
    for name, (zero, one) in gate.items():
        if name == "local_summer_tmean":
            if "local_normals" not in params:
                continue
            x = local_summer_tmean(df, params["local_normals"])
        else:
            x = np.where(inside, normals[name][i, j].astype(float), np.nan)
        out *= np.where(np.isfinite(x), np.clip((x - zero) / (one - zero), 0.0, 1.0), 1.0)
    return out


def local_summer_tmean(df, normals):
    """June-August mean (°C) at each place's own altitude, where it is known."""
    from bloom import monthly_normals
    elevation = df["Elevation (m)"] if "Elevation (m)" in df else np.full(len(df), np.nan)
    return monthly_normals(normals, df["Latitude"].to_numpy(float), df["Longitude"].to_numpy(float),
                           elevation)[:, 5:8].mean(axis=1)


def ph_gate_values(df, params):
    """Per-row 0-1 from the soil pH for a species that cannot grow on acid ground (the black
    truffle): 0 at `pH_gate[0]` and below, 1 from `pH_gate[1]`, linear between. 1.0 without
    a gate or without a pH (no evidence)."""
    gate = params.get("pH_gate")
    if gate is None or "ph_level" not in df:
        return 1.0
    ph = df["ph_level"].to_numpy(float)
    return np.where(np.isnan(ph), 1.0, np.clip((ph - gate[0]) / (gate[1] - gate[0]), 0.0, 1.0))

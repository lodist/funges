"""The learned plant season replaces a species' fixed months where its grid reaches."""
import hashlib
import io
import json

import numpy as np
import pandas as pd
import pytest

import forecast_pipeline as fp
import seasonality as sn

WEEKS = len(sn.PHENOLOGY_WEEK_DOY)


def _model(peak_week=0, lat=(45.0, 44.75), lon=(10.0, 10.25)):
    """Every cell peaks in one week (ratio 1), half that the week after, nothing otherwise."""
    ratio = np.zeros((WEEKS, len(lat), len(lon)), np.uint8)
    ratio[peak_week], ratio[(peak_week + 1) % WEEKS] = 254, 127
    return {"lat": np.array(lat), "lon": np.array(lon), "ratio": ratio}


def _rows(dates, lat=45.0, lon=10.0):
    return pd.DataFrame({"Date": pd.to_datetime(dates), "Latitude": lat, "Longitude": lon, "climate_zone": np.nan})


def test_a_place_reads_its_week_blended_with_the_next():
    first, second = sn.PHENOLOGY_WEEK_DOY[:2]
    days = pd.to_datetime("2026-01-01") + pd.to_timedelta([first - 1, (first + second) / 2 - 1, second - 1], unit="D")
    assert np.allclose(sn.phenology_ratio(_rows(days.floor("D")), _model()), [1.0, 0.75, 0.5], atol=0.08)


def test_the_learned_season_takes_over_from_the_months():
    # Elderflower in Palermo peaks in mid-April; fixed months of June and July miss it.
    params = {"season_months": [6, 7], "season_factor": 0.5}
    april = _rows(["2026-04-12"])
    week = int(np.argmin(np.abs(sn.PHENOLOGY_WEEK_DOY - 102)))   # 12 April
    months = sn.season_multiplier_for_species(april, "x", params, {}) * sn.season_gate_for_species(april, "x", params, {})
    learned = {**params, "phenology": _model(peak_week=week)}
    factor = sn.season_multiplier_for_species(april, "x", learned, {}) * sn.season_gate_for_species(april, "x", learned, {})
    assert months[0] < 0.5 and factor[0] > 0.95


def test_rose_hips_fade_after_november():
    # Every week at its peak, as the learned season nearly reads them from October to January.
    def factor(specie, lat, lon, **params):
        flat = {**_model(lat=(lat, lat - 0.25), lon=(lon, lon + 0.25)), "ratio": np.full((WEEKS, 2, 2), 254, np.uint8)}
        days = _rows(["2026-10-15", "2026-11-15", "2026-12-15", "2027-01-15", "2027-02-15"], lat=lat, lon=lon)
        params = params or {"phenology": flat}
        return (sn.season_multiplier_for_species(days, specie, params, {})
                * sn.season_gate_for_species(days, specie, params, {}))

    sardinia, denmark, ohio = factor("rose_hips", 40.0, 9.0), factor("rose_hips", 56.0, 9.0), factor("rose_hips", 40.0, -83.0)
    assert np.allclose(sardinia, [1.0, 1.0, 0.9, 0.8, 0.6], atol=0.01)
    assert np.allclose(denmark, [1.0, 1.0, 0.7, 0.65, 0.35], atol=0.01)
    assert np.allclose(ohio, [1.0, 1.0, 0.4, 0.35, 0.2], atol=0.01)
    # No line across Europe: halfway between south and north lies halfway between their fades.
    assert np.allclose(factor("rose_hips", 46.0, 9.0), (sardinia + denmark) / 2, atol=0.01)
    assert np.allclose(factor("elderberry", 40.0, 9.0), 1.0)
    # On its months (off the grid, and in Australia and New Zealand) nothing changes.
    months = {"season_months": [8, 9, 10, 11], "season_factor": 0.5}
    assert np.allclose(factor("rose_hips", 40.0, 9.0, **months), factor("x", 40.0, 9.0, **months))


def test_off_the_grid_the_months_stay():
    params = {"season_months": [5, 6], "season_factor": 0.5}
    canaries = _rows(["2026-04-22"], lat=28.3, lon=-16.5)
    learned = {**params, "phenology": _model()}
    for part in (sn.season_multiplier_for_species, sn.season_gate_for_species):
        assert np.allclose(part(canaries, "x", learned, {}), part(canaries, "x", params, {}))


def _write(tmp_path, corrupt=False):
    buffer = io.BytesIO()
    m = _model()
    np.savez_compressed(buffer, lat=m["lat"], lon=m["lon"], species=np.array(["elderflower", "blackberry"]),
                        ratio=np.stack([m["ratio"], m["ratio"]]))
    data = buffer.getvalue()
    path = tmp_path / "phenology.json"
    path.write_text(json.dumps({"continents": {"EU": {"file": "models/phenology/x/phenology_EU.npz",
                                                      "sha256": hashlib.sha256(data).hexdigest(),
                                                      "species": ["elderflower", "blackberry"]}}}))
    return path, (lambda key: data + (b"x" if corrupt else b""))


def test_attach_gives_each_shipped_species_its_season_grid(tmp_path):
    path, fetch = _write(tmp_path)
    params = {"elderflower": {}, "nettle": {}}
    fp.attach_phenology(params, "SE", path, fetch)
    assert params["elderflower"]["phenology"]["ratio"].shape == (WEEKS, 2, 2)
    assert "phenology" not in params["nettle"]


def test_russia_reads_europes_season_as_far_as_its_grid_goes(tmp_path):
    """Sweet violet was 1 in Russia and 0 across the Estonian border on 29 December 2026."""
    path, fetch = _write(tmp_path)
    months = {"season_months": [2, 3, 4]}
    params = {"elderflower": dict(months)}
    fp.attach_phenology(params, "RU", path, fetch)
    on_grid, beyond = (_rows(["2026-12-20"], lon=lon) for lon in (10.0, 60.0))
    gate = lambda rows, p: sn.season_gate_for_species(rows, "elderflower", p, {})[0]
    assert gate(on_grid, months) > 0 and gate(on_grid, params["elderflower"]) == 0
    assert gate(beyond, params["elderflower"]) == gate(beyond, months)
    australia = {"elderflower": {}}
    fp.attach_phenology(australia, "ANZ", path, fetch)
    assert "phenology" not in australia["elderflower"]


def test_a_file_that_fails_its_checksum_leaves_the_months(tmp_path, capsys):
    path, fetch = _write(tmp_path, corrupt=True)
    params = {"elderflower": {}}
    fp.attach_phenology(params, "NE", path, fetch)
    assert "phenology" not in params["elderflower"] and "months stay" in capsys.readouterr().out


def test_a_tail_below_a_tenth_of_the_peak_stays_closed():
    # Wild strawberry, North Europe: September brings 8% of June's fruit per sighting. The
    # fungi curves' gate (fully open at 10% of the peak) would keep it in season.
    tail = _model()
    tail["ratio"][2] = 20                                   # 20/254 = 8% of the peak
    september = sn.PHENOLOGY_WEEK_DOY[2]
    row = _rows(pd.to_datetime("2026-01-01") + pd.to_timedelta([september - 1], unit="D"))
    params = {"season_months": [6, 7], "phenology": tail}
    assert sn.season_gate_for_species(row, "x", params, {})[0] == 0.0
    assert sn.phenology_gate(1.0) == 1.0 and 0 < sn.phenology_gate(0.2) < 1


def test_the_season_reads_warmth_to_date_from_the_normals():
    """A place's normal warmth since 1 January (degree-days over 5 C) and its normal temperature
    that day: the learned season's clock, so a southern spring does not leak north."""
    import numpy as np
    import fit_phenology as fph
    lat = np.array([60.0, 50.0, 40.0])
    grid = {"lat": lat, "lon": np.array([0.0, 1.0]),
            "tmean": np.stack([np.full((3, 2), t) for t in (0, 0, 5, 10, 15, 20, 22, 20, 15, 10, 5, 0)], axis=0) +
                     np.array([-6.0, 0.0, 6.0])[None, :, None],
            "rain": np.ones((12, 3, 2)), "rh": np.ones((12, 3, 2))}
    rows = fph.calendar_rows(np.array([60.0, 40.0, 40.0]), np.zeros(3), np.array([105, 105, 196]), grid)
    assert rows.loc[0, "gdd_normal"] < rows.loc[1, "gdd_normal"] < rows.loc[2, "gdd_normal"]  # cold north, then later in the year
    assert rows.loc[1, "norm_tmean_day"] == pytest.approx(16.0, abs=0.6)   # mid-April between April 10 and May 15, +6


def test_a_guarded_season_stays_within_a_month_of_its_months():
    import fit_phenology as fph
    week_month = (pd.Timestamp("2026-01-01") + pd.to_timedelta(np.asarray(sn.PHENOLOGY_WEEK_DOY) - 1, unit="D")).month
    shut = fph.outside_months([3, 4, 5])
    assert set(week_month[shut]) == {1, 7, 8, 9, 10, 11, 12}
    assert not set(week_month[shut]) & {2, 3, 4, 5, 6}


def test_a_season_shipped_shut_closes_its_cold_weeks_and_dead_band_months():
    """US West: a mild coast and a cold inland at 48 N, a mild coast at 44 N. Below 2 C only the
    inland winter shuts, and a dead July at 48-52 N only the two places in that band."""
    import fit_phenology as fph
    mild = [6, 7, 9, 11, 13, 15, 17, 17, 15, 12, 9, 7]
    cold = [-6, -4, 3, 8, 12, 16, 19, 19, 14, 8, 3, -5]
    grid = {"lat": np.array([48.0, 44.0]), "lon": np.array([-124.0, -117.0]),
            "tmean": np.array([[[m, c], [m, m]] for m, c in zip(mild, cold)], float)}
    shut = fph.shut_weeks([48.0, 48.0, 44.0], [-124.0, -117.0, -124.0], grid, ["USW-48N-7"], cold=2.0)
    month = fph.WEEK_MONTH
    assert shut[month == 7, :2].all() and not shut[month == 7, 2].any()
    assert shut[month == 1, 1].all() and not shut[month == 1][:, [0, 2]].any()
    assert not shut[np.isin(month, [4, 5, 6, 8, 9])].any()


def test_a_plant_that_keeps_its_months_reads_open_in_them_and_learned_outside():
    """Dandelion keeps February to November fully open; its learned season decides only December
    and January (here open nowhere, so they shut)."""
    import fit_phenology as fph

    class Nowhere:
        def predict(self, rows):
            return np.zeros(len(rows))

    params = {r: {"dandelion": {"season_months": list(range(2, 12))}} for r in ("NE", "SE", "USE", "USW")}
    kept = fph.kept_weeks("dandelion", params)
    assert fph.kept_weeks("nettle", params) == {}
    assert set(fph.WEEK_MONTH[kept["US"]]) == set(range(2, 12))
    grid = {"lat": np.array([33.0, 32.75]), "lon": np.array([-84.5, -84.25]),
            "tmean": np.full((12, 2, 2), 10.0), "rain": np.ones((12, 2, 2)), "rh": np.ones((12, 2, 2))}
    rows = pd.DataFrame({"box": "US", "cell_lat": 33.0, "cell_lon": -84.5, "doy": [15, 46, 196, 349]})
    factor = fph.shipped_factor(Nowhere(), rows, {"USE": grid}, kept=kept)
    assert np.allclose(factor, [0.0, 1.0, 1.0, 0.0])


def test_ripe_keeps_the_fruit_photographed_ripe_and_unbudded_leaves_drop_the_buds():
    import fit_phenology as fph
    s = pd.DataFrame({"id": [1, 2, 3, 4], "fruiting": [True, True, False, False], "flowering": [False] * 4,
                      "budding": [False, False, True, False], "no_flowers": [False, False, True, True]})
    tags = fph.stages(s, ripe=[1, 3], unripe=[2, 4])
    assert tags["ripe"].tolist() == [True, False, False, False]          # 3 is "ripe" but not fruiting
    assert tags["leaves_to_pods"].tolist() == [False, True, True, True]  # 1 ripe seeds, 2 green pods, 3-4 leaves
    assert tags["leaves"].tolist() == [False, False, True, True]
    assert tags["leaves_unbudded"].tolist() == [False, False, False, True]
    flowers = fph.stages(s.assign(flowering=[False, True, False, False]))["flowering_or_leaves"]
    assert flowers.tolist() == [False, True, True, True]                  # fruit alone is not a flower or a leaf

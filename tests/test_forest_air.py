"""The air at each place's forest: moved from the forecast model's ground by the rate around the place, kept
night after night, and read by the cold floor in place of the stored temperature."""
import numpy as np
import pandas as pd
import pytest

import _phase2_fixture as fx
import forecast_pipeline as fp
import forest_air
import hourly_weather

H = hourly_weather.HOUR
# A valley and its slopes: six places within RADIUS_KM, the model's ground under them 300 to 1300 m.
LAT, LON = np.array([46.20, 46.26, 46.32, 46.20, 46.26, 46.32]), np.array([9.00, 9.00, 9.00, 9.075, 9.075, 9.075])
GROUND = np.array([300.0, 500, 700, 900, 1100, 1300])


@pytest.fixture
def store(tmp_path, monkeypatch):
    monkeypatch.setattr(hourly_weather, "OUT_DIR", tmp_path)
    heights = tmp_path / "forest_heights_EU.parquet"
    pd.DataFrame({"lat": LAT, "lon": LON, "forest_m": GROUND + 400}).to_parquet(heights)
    monkeypatch.setattr(forest_air, "HEIGHTS", heights)
    return tmp_path


def _night(start, air, hours=168):
    """hourly_weather.run's frame from `start`: the air of each UTC day, the same all day long."""
    time = pd.date_range(start + H, periods=hours, freq="h")
    days = (time - H).strftime("%Y-%m-%d")
    return pd.DataFrame({"time": time.repeat(len(LAT)), "lat": np.tile(LAT, hours), "lon": np.tile(LON, hours),
                         "t2m_c": np.repeat([air(day) for day in days], len(LAT)).astype(np.float32),
                         "ground_m": np.tile(GROUND, hours).astype(np.float32)})


def _rows(*dates, place=0):
    return pd.DataFrame({"Latitude": LAT[place], "Longitude": LON[place], "Date": pd.to_datetime(list(dates))})


def test_the_air_moves_at_the_rate_it_changes_with_height_around_the_place():
    level = 12.0 - 0.004 * GROUND
    air = np.column_stack([level, np.full(6, 5.0), level])
    ground = np.tile(GROUND[:, None], 3)
    ground[:, 2] += 200.0                                   # a night of another model's ground
    moved = forest_air.to_forest(air, ground, GROUND + 400, LAT, LON)
    assert np.allclose(moved[:, 0] - level, -0.004 * 400, atol=0.5)      # near the 0.4 °C per 100 m around it
    assert (moved[:, 1] > 5.0 - 0.0065 * 400).all()                       # an even valley cools less than LAPSE
    assert np.allclose(moved[:, 2] - level, (moved[:, 0] - level) / 2)    # half the way up, half the change
    flat = forest_air.to_forest(level[:1, None], GROUND[:1, None], GROUND[:1] + 400, LAT[:1], LON[:1])
    assert np.isclose(flat[0, 0] - level[0], -0.0065 * 400)               # no slope around to read: LAPSE


def test_a_place_whose_height_or_air_is_unknown_stays_unknown():
    air = np.array([[4.0], [np.nan], [4.0]])
    moved = forest_air.to_forest(air, np.full((3, 1), 500.0), np.array([600.0, 600.0, np.nan]), LAT[:3], LON[:3])
    assert np.isfinite(moved).ravel().tolist() == [True, False, False]


def test_each_night_adds_its_days_and_keeps_the_older_ones(store):
    start = pd.Timestamp("2026-12-01 18:00", tz="UTC")
    forest_air.nightly("SE", _night(start, lambda day: 10.0))
    first = pd.read_parquet(store / "SE" / "forest_air.parquet")
    # The run's first day began before it and is not complete; its last one ends at 18z.
    assert [c for c in first if c.startswith("2026")] == [f"2026-12-0{d}" for d in range(2, 8)]
    forest_air.nightly("SE", _night(start + 24 * H, lambda day: 2.0))
    both = pd.read_parquet(store / "SE" / "forest_air.parquet")
    assert [c for c in both if c.startswith("2026")] == [f"2026-12-0{d}" for d in range(2, 9)]
    assert (both["2026-12-02"] == first["2026-12-02"]).all()     # past the second run's start: the first's stands
    assert (both["2026-12-03"] < first["2026-12-03"] - 7).all()  # ahead of it: the newer forecast


def test_the_week_is_the_seven_days_before_a_date(store):
    start = pd.Timestamp("2026-12-01 00:00", tz="UTC")
    forest_air.nightly("SE", _night(start, lambda day: float(day[-2:]), hours=10 * 24))
    stored = pd.read_parquet(store / "SE" / "forest_air.parquet")
    week = forest_air.week("SE", _rows("2026-12-08", "2026-12-11", "2026-12-13", "2026-12-06", "2026-12-05"))
    days = [f"2026-12-{d:02d}" for d in range(1, 11)]
    of = stored[days].to_numpy(float)[0]
    assert np.allclose(week[:2], [of[0:7].mean(), of[3:10].mean()], atol=1e-4)
    assert np.allclose(week[2:4], [of[5:10].mean(), of[0:5].mean()], atol=1e-4)   # five of the seven known: enough
    assert np.isnan(week[4])                                                       # four: not


def test_places_and_regions_without_forest_air_read_nothing(store):
    assert np.isnan(forest_air.week("SE", _rows("2026-12-08"))).all()                # no night kept yet
    forest_air.nightly("SE", _night(pd.Timestamp("2026-12-01", tz="UTC"), lambda day: 3.0))
    assert np.isnan(forest_air.week("SE", _rows("2026-12-08").assign(Latitude=50.0))).all()
    assert np.isfinite(forest_air.week("SE", _rows("2026-12-08"))).all()
    assert forest_air.nightly("USE", _night(pd.Timestamp("2026-12-01", tz="UTC"), lambda day: 3.0)) is None
    assert np.isnan(forest_air.week("USE", _rows("2026-12-08"))).all()


def test_the_cold_floor_reads_the_air_at_the_forest_where_it_is_known():
    stored_week = np.array([6.0, 6.0, 0.0])
    rows = pd.DataFrame({"forest_air_week": [1.5, np.nan, 4.0]})
    lines = {"cold_floor": [0.0, 4.0], "cold_floor_air": [1.0, 2.0]}
    assert np.allclose(fp.cold_factor(rows, stored_week, lines), [0.5, 1.0, 1.0])
    assert np.allclose(fp.cold_factor(rows, stored_week, {"cold_floor": [0.0, 4.0]}), [1.0, 1.0, 0.0])   # no such line
    assert np.allclose(fp.cold_factor(pd.DataFrame(index=range(3)), stored_week, lines), [1.0, 1.0, 0.0])  # no such air
    assert np.all(fp.cold_factor(rows, stored_week, {}) == 1.0)


def test_the_nightly_scores_read_the_week_at_the_forest(store, monkeypatch):
    for step in ("blend_neighbour_settings", "spatial_smooth_scores"):
        monkeypatch.setattr(fp, step, lambda frame, *args: frame)
    places = pd.DataFrame([base[1:] for bases in fx.BASE_PER_COORD for base in bases], columns=["lat", "lon"])
    days = pd.date_range(fx.TODAY - pd.Timedelta(days=8), periods=16).strftime("%Y-%m-%d")
    frost_at_the_first = np.where(np.arange(6)[:, None] == 0, -5.0, 12.0)
    (store / "NE").mkdir()
    places.join(pd.DataFrame(np.tile(frost_at_the_first, len(days)), columns=days)).to_parquet(store / "NE" / "forest_air.parquet")
    fx.history_df().to_parquet(store / "history.parquet", index=False)

    def scores(line):
        params = {species: {**p, **line} for species, p in fx.species_params().items()}
        out = fp._merge_and_score(fx.config(), fx.forward_df(), params, fx.zone_curves(),
                                  main_data_path=str(store / "history.parquet"))
        assert "forest_air_week" not in out
        return out[pd.to_datetime(out["Date"]) >= fx.TODAY].set_index("Location_Id")[fx.score_columns()]
    before, after = scores({}), scores({"cold_floor_air": [1.0, 4.0]})
    assert (before.loc["B0"] > 0).any(axis=None) and (after.loc["B0"] == 0).all(axis=None)
    assert after.drop("B0").equals(before.drop("B0"))      # 12 °C at the others: no floor

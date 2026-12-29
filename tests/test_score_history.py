from pathlib import Path

import numpy as np
import pandas as pd
import pyarrow.parquet as pq
import pytest

import score_history as sh

TODAY = pd.Timestamp("2026-12-30")      # a Wednesday


def _master(path, first="2026-11-04", last="2027-01-05", places=("Town_b", "Town_a"), **columns):
    days = pd.date_range(first, last)
    frame = pd.DataFrame({"Location_Id": np.tile(places, len(days)), "Date": days.repeat(len(places))})
    for name, value in {"Rain": np.arange(len(frame), dtype=float), **columns}.items():
        frame[name] = value
    frame.to_parquet(path, index=False, row_group_size=25)      # groups that start and end mid-week
    return frame


def _read(parts):
    return pd.concat([part.read().to_pandas() for part in parts], ignore_index=True)


def _sorted(frame):
    return frame.sort_values(["Location_Id", "Date"]).reset_index(drop=True)


def test_the_master_keeps_whole_weeks_past_every_late_day():
    assert sh.first_kept(TODAY) == pd.Timestamp("2026-12-14")
    for back in range(14):      # whatever the weekday
        today = TODAY - pd.Timedelta(days=back)
        kept = sh.first_kept(today)
        assert kept.weekday() == 0 and 16 <= (today - kept).days <= 22


def test_weeks_and_master_together_hold_every_day_once(tmp_path):
    master = tmp_path / "SE_weather_data.parquet"
    before = _master(master)
    kept = sh.first_kept(TODAY)
    sh.put_away(master, master, kept)
    weeks = sh.weeks(master)
    # The first week starts mid-week, as the history did (12 April 2026, a Sunday).
    assert list(weeks) == list(pd.date_range("2026-11-02", "2026-12-07", freq="7D"))
    for start, path in weeks.items():
        week = pq.read_table(path).to_pandas()
        assert week["Date"].between(start, start + pd.Timedelta(days=6)).all()
        pd.testing.assert_frame_equal(week, _sorted(week))
    # A run that stopped here published no new master: its days are not read twice.
    pd.testing.assert_frame_equal(_sorted(_read(sh.parts(master))), _sorted(before))
    before[before["Date"] >= kept].to_parquet(master, index=False)
    pd.testing.assert_frame_equal(_sorted(_read(sh.parts(master))), _sorted(before))


def test_a_reader_gets_only_the_weeks_it_needs(tmp_path):
    master = tmp_path / "SE_weather_data.parquet"
    frame = _master(master)
    sh.put_away(master, master, sh.first_kept(TODAY))
    frame[frame["Date"] >= sh.first_kept(TODAY)].to_parquet(master, index=False)
    assert len(sh.parts(master, TODAY)) == 1
    assert len(sh.parts(master, "2026-12-13")) == 2     # a Sunday, the last day of its week
    assert len(sh.parts(master, "2026-12-06")) == 3
    assert sh.first_day(sh.parts(master, "2026-12-13")[0]) == pd.Timestamp("2026-12-07")


def test_a_week_that_has_its_file_keeps_it(tmp_path):
    master = tmp_path / "SE_weather_data.parquet"
    _master(master)
    sh.put_away(master, master, sh.first_kept(TODAY))
    _master(master, first="2026-12-10", Rain=0.0)       # an older copy put back, half a week and other values
    sh.put_away(master, master, sh.first_kept(TODAY))
    week = pq.read_table(sh.weeks(master)[pd.Timestamp("2026-12-07")]).to_pandas()
    assert len(week) == 14 and (week["Rain"] > 0).all()


def test_nothing_to_put_away(tmp_path, capsys):
    master = tmp_path / "SE_weather_data.parquet"
    _master(master, first="2026-12-14")
    sh.put_away(master, master, sh.first_kept(TODAY))
    assert sh.weeks(master) == {} and capsys.readouterr().out == ""


class _Bucket:
    """R2 as score_history uses it: files under a folder."""

    def __init__(self, folder):
        self.folder, self.log = folder, []

    def get_paginator(self, name):
        assert name == "list_objects_v2"
        return self

    def paginate(self, Bucket, Prefix):
        keys = [p.relative_to(self.folder).as_posix() for p in self.folder.rglob("*") if p.is_file()]
        yield {"Contents": [{"Key": k} for k in keys if k.startswith(Prefix)]} if keys else {}

    def upload_file(self, local, bucket, key):
        self.log.append(key)
        target = self.folder / key
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(open(local, "rb").read())


def test_on_r2_the_weeks_lie_beside_the_master_and_a_copy_stays_here(tmp_path, monkeypatch):
    bucket = _Bucket(tmp_path / "r2")
    monkeypatch.setenv("R2_BUCKET_NAME", "b")
    monkeypatch.setattr(sh.r2, "client", lambda: bucket)
    monkeypatch.setattr(sh.r2, "open_file", lambda path: str(bucket.folder / sh.r2.key(path)))
    monkeypatch.setattr(sh, "COPIES", tmp_path / "copies")
    url = "https://data.example/EU/SE/SE_weather_data.parquet"
    local = bucket.folder / "EU/SE/SE_weather_data.parquet"
    local.parent.mkdir(parents=True)
    before = _master(local, first="2026-11-30")
    sh.put_away(url, local, sh.first_kept(TODAY))
    names = ["2026-11-30.parquet", "2026-12-07.parquet"]
    assert bucket.log == [f"EU/SE/SE_weather_data/{name}" for name in names]
    assert sorted(p.name for p in (tmp_path / "copies/SE_weather_data").iterdir()) == names
    before[before["Date"] >= sh.first_kept(TODAY)].to_parquet(local, index=False)
    pd.testing.assert_frame_equal(_sorted(_read(sh.parts(url))), _sorted(before))
    # The copies beside the kept master read the same way.
    before[before["Date"] >= sh.first_kept(TODAY)].to_parquet(tmp_path / "copies/SE_weather_data.parquet", index=False)
    pd.testing.assert_frame_equal(_sorted(_read(sh.parts(tmp_path / "copies/SE_weather_data.parquet"))), _sorted(before))


def test_a_failed_upload_stops_the_run_and_the_next_one_sends_the_week_again(tmp_path, monkeypatch):
    bucket = _Bucket(tmp_path / "r2")
    monkeypatch.setenv("R2_BUCKET_NAME", "b")
    monkeypatch.setattr(sh.r2, "client", lambda: bucket)
    monkeypatch.setattr(sh, "COPIES", tmp_path / "copies")
    local = tmp_path / "local.parquet"
    _master(local, first="2026-12-07")
    send = bucket.upload_file
    monkeypatch.setattr(bucket, "upload_file", lambda *args: (_ for _ in ()).throw(ConnectionError("dropped")))
    url = "https://data.example/SE_weather_data.parquet"
    with pytest.raises(ConnectionError):
        sh.put_away(url, local, sh.first_kept(TODAY))
    monkeypatch.setattr(bucket, "upload_file", send)
    sh.put_away(url, local, sh.first_kept(TODAY))
    assert bucket.log == ["SE_weather_data/2026-12-07.parquet"]


def test_the_seasonal_maps_and_the_replay_read_across_the_weeks(tmp_path, monkeypatch):
    import bloom

    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[1] / "scripts"))
    import qa_replay

    whole, master = tmp_path / "whole.parquet", tmp_path / "SE_weather_data.parquet"
    frame = _master(whole, **{"Latitude": 45.0, "Longitude": 9.0, "Elevation (m)": 200.0,
                              "Temperature (C) Max": 12.0, "Temperature (C) Min": 4.0})
    frame["Temperature (C) Max"] += frame["Rain"]       # another value every day
    frame.to_parquet(whole, index=False)
    sh.put_away(master, whole, sh.first_kept(TODAY))
    frame[frame["Date"] >= sh.first_kept(TODAY)].to_parquet(master, index=False)

    first = pd.Timestamp("2026-11-20")
    for one, split in zip(bloom._cells(whole, first, 45), bloom._cells(master, first, 45)):
        np.testing.assert_allclose(one, split)
    span = pd.Timestamp("2026-11-20"), pd.Timestamp("2026-12-20")
    days = qa_replay.read_days(master, ["Location_Id", "Date", "Rain", "not_there"], *span, ["Town_a"])
    wanted = frame[frame["Date"].between(*span) & (frame["Location_Id"] == "Town_a")]
    assert _sorted(days)["Rain"].tolist() == _sorted(wanted)["Rain"].tolist()

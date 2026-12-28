"""ERA5 rain for past days: local-day totals at each fetched coord."""
from datetime import date, timedelta

import netCDF4
import numpy as np
import pandas as pd

import era5_rain as er

DAY = date(2026, 10, 1)


def _hours(first="2026-09-30 01:00", periods=72):
    """Hourly valid times; each value is the rain of the hour ending then (UTC)."""
    return pd.date_range(first, periods=periods, freq="h")


def _one_cell(times, rain_at):
    hourly = np.zeros((len(times), 1, 1))
    for when, mm in rain_at.items():
        hourly[times.get_loc(pd.Timestamp(when)), 0, 0] = mm
    return hourly


def _rain(hourly, times, coords, lats=(50.0,), lons=(0.0,), days=(DAY,)):
    return er.local_day_rain(hourly, times, np.array(lats), np.array(lons), coords, list(days))


def test_rain_is_summed_over_the_local_day():
    times = _hours()
    hourly = _one_cell(times, {"2026-10-01 00:00": 5.0, **{
        f"2026-10-01 {h:02d}:00": 1.0 for h in range(1, 24)}, "2026-10-02 00:00": 1.0})
    # At 0° the local day is the UTC day: the hour ending 1 Oct 00:00 belongs to 30 Sep.
    row = _rain(hourly, times, [(50.0, 0.0)]).iloc[0]
    assert row["Date"] == "2026-10-01"
    assert row["TotalPrecipitation_mm"] == 24.0


def test_local_day_follows_longitude():
    times = _hours()
    hourly = _one_cell(times, {"2026-10-01 03:00": 7.0, "2026-10-02 05:00": 2.0})
    # At 105° W a local day runs 07:00-07:00 UTC: 03:00 on 1 Oct is still 30 Sep there.
    row = _rain(hourly, times, [(40.0, -105.0)], lats=(40.0,), lons=(-105.0,)).iloc[0]
    assert row["TotalPrecipitation_mm"] == 2.0


def test_rain_hours_count_hours_with_at_least_a_tenth_of_a_millimetre():
    times = _hours()
    hourly = _one_cell(times, {"2026-10-01 02:00": 0.05, "2026-10-01 03:00": 0.1,
                               "2026-10-01 04:00": 2.0})
    assert _rain(hourly, times, [(50.0, 0.0)]).iloc[0]["Rain Hours"] == 2


def test_a_day_without_all_its_hours_is_left_out():
    times = _hours(periods=40)  # ends 1 Oct 16:00, before the day is complete
    hourly = _one_cell(times, {"2026-10-01 02:00": 3.0})
    assert _rain(hourly, times, [(50.0, 0.0)]).empty


def test_a_day_with_a_blank_hour_is_left_out():
    times = _hours()
    hourly = _one_cell(times, {"2026-10-01 02:00": 3.0})
    hourly[times.get_loc(pd.Timestamp("2026-10-01 05:00")), 0, 0] = np.nan
    assert _rain(hourly, times, [(50.0, 0.0)]).empty


def test_each_coord_reads_its_nearest_cell():
    times = _hours()
    hourly = np.zeros((len(times), 1, 2))
    hourly[times.get_loc(pd.Timestamp("2026-10-01 12:00")), 0, 1] = 4.0
    rows = _rain(hourly, times, [(50.0, 0.1), (50.0, 0.4)], lons=(0.0, 0.5))
    assert rows["TotalPrecipitation_mm"].tolist() == [0.0, 4.0]
    assert rows["Rain Measured"].all()


def test_the_order_holds_every_coords_nearest_cell():
    # South Europe's box stopped at 12° E while its coords reach 18° W: from 28 Sep 2026
    # Spain, France and north-west Italy read the rain of the box's edge.
    coords = [(40.4, -3.7), (45.07, 7.69), (27.66, 44.73)]
    assert er.box(coords) == er.EU_BOX
    (south, north), (west, east) = er.box(coords)
    hourly = np.zeros((72, int((north - south) * 4) + 1, int((east - west) * 4) + 1))
    lats, lons = np.arange(south, north + 0.01, 0.25), np.arange(west, east + 0.01, 0.25)
    hourly[:, 52, 83] = 1.0                                   # the cell over Madrid only
    rows = er.local_day_rain(hourly, _hours(), lats, lons, coords, [DAY])
    assert rows["TotalPrecipitation_mm"].tolist() == [24.0, 0.0, 0.0]


def test_each_continent_orders_one_box():
    # Copernicus queues two orders per account and dataset: US West's, the night's fourth, was
    # turned away from 22 Oct 2026. One box per continent: two orders a night.
    east = [(25.1, -80.3), (49.3, -67.2), (45.5, -106.4)]
    west = [(31.3, -124.7), (48.9, -100.0), (40.0, -81.8)]
    assert er.box(east) == er.box(west) == er.US_BOX
    assert er.box(east + [(24.6, -81.0)])[0][0] == 24.5  # a coord outside grows the box
    south = [(27.6, -17.9), (54.9, 44.7), (40.4, -3.7)]
    north = [(70.7, 30.9), (49.6, -24.4), (59.3, 18.1)]
    assert er.box(south) == er.box(north) == er.EU_BOX
    # Australia/New Zealand orders its own: Europe's box stretched to Dunedin would be most of the world.
    anz = [(-16.2, 145.0), (-47.2, 168.0), (-31.9, 114.7), (-37.6, 178.5)]
    assert er.box(anz) == er.ANZ_BOX
    # So does Russia, Kaliningrad to Chukotka; its west alone would still fit Europe's.
    russia = [(54.7, 20.5), (55.75, 37.6), (43.1, 131.9), (64.7, 177.5), (77.7, 104.3)]
    assert er.box(russia) == er.RU_BOX
    assert er.continent([(55.75, 37.6), (59.9, 30.3)]) == "EU"


class _Reply:
    def __init__(self, body):
        self.body = body

    def json(self):
        return self.body

    def raise_for_status(self):
        pass


def _copernicus(monkeypatch, open_orders, status="accepted"):
    """A Copernicus holding `open_orders` (status -> requests); returns the orders placed."""
    placed = []
    now = pd.Timestamp.now("UTC").tz_localize(None).isoformat()

    def get(url, params=None, **_):
        if url.endswith("/jobs"):
            return _Reply({"jobs": [{"jobID": f"{params['status']}-{i}", "created": now}
                                    for i in range(len(open_orders.get(params["status"], [])))]})
        if url.endswith("/results"):
            return _Reply({"traceback": "Maximum number queued requests for this dataset has been reached."})
        job = url.rsplit("/", 1)[1]
        if job == "new":
            return _Reply({"status": status})
        kind, i = job.rsplit("-", 1)
        return _Reply({"metadata": {"request": {"ids": open_orders[kind][int(i)]}}})

    def post(url, json=None, **_):
        placed.append(json["inputs"])
        return _Reply({"jobID": "new"})

    monkeypatch.setattr(er.requests, "get", get)
    monkeypatch.setattr(er.requests, "post", post)
    return placed


def test_the_box_is_ordered_once_a_night(monkeypatch):
    # US East orders the shared box; US West, finding that order in, does not place a twin.
    (lat, lon), today = er.US_BOX, date(2026, 10, 25)
    placed = _copernicus(monkeypatch, {})
    er.place_orders("key", lat, lon, today, wait=0)
    assert len(placed) == 1
    twin = _copernicus(monkeypatch, {"accepted": [placed[0]]})
    er.place_orders("key", lat, lon, today, wait=0)
    assert twin == []
    # Last night's order, for other days, is no twin.
    yesterday = er.cds_request(pd.date_range("2026-10-13", "2026-10-19").date, lat, lon)
    again = _copernicus(monkeypatch, {"successful": [yesterday]})
    er.place_orders("key", lat, lon, today, wait=0)
    assert len(again) == 1


def test_four_boxes_take_turns():
    # Copernicus queues two orders per dataset and four boxes order: each night two sit out.
    nights = [date(2026, 11, 1) + timedelta(days=n) for n in range(30)]
    for night in nights:
        assert sum(er.sits_out(name, night) for name in er.BOXES) == 2
    # A night asks for days 6-10 back, so each day is still asked for at least twice.
    for name in er.BOXES:
        on = {night for night in nights if not er.sits_out(name, night)}
        day = nights[0] - timedelta(days=er.NEWEST_DAY)
        while day + timedelta(days=er.OLDEST_DAY) <= nights[-1]:
            asks = sum(day + timedelta(days=back) in on for back in range(er.NEWEST_DAY, er.OLDEST_DAY + 1))
            assert asks >= 2, (name, day)
            day += timedelta(days=1)


def test_a_box_sitting_out_places_no_order(monkeypatch, capsys):
    monkeypatch.setenv("CDSAPI_KEY", "x")
    monkeypatch.setattr(er.time, "sleep", lambda seconds: None)
    placed = _copernicus(monkeypatch, {})
    off = next(night for night in (date(2026, 11, 1) + timedelta(days=n) for n in range(3))
               if er.sits_out("ANZ", night))
    er.start([(-37.8, 145.0)], off)
    assert placed == [] and "places no order tonight" in capsys.readouterr().out
    er.start([(-37.8, 145.0)], off + timedelta(days=1))
    assert len(placed) == 1 and placed[0]["area"] == er.area(*er.ANZ_BOX)


def test_an_order_turned_away_says_why(monkeypatch, capsys):
    _copernicus(monkeypatch, {}, status="rejected")
    (lat, lon) = er.EU_BOX
    er.place_orders("key", lat, lon, date(2026, 10, 25), wait=0)
    assert "turned away: Maximum number queued requests" in capsys.readouterr().out


def test_a_coord_off_the_downloaded_grid_keeps_its_stored_rain():
    # No measured row means the stored rain stays. Read from the grid's edge instead, a
    # coord carries another place's rain, as South Europe's west of 12° E did.
    times = _hours()
    hourly = np.ones((len(times), 1, 2))
    rows = _rain(hourly, times, [(50.0, 0.4), (50.0, 5.0), (52.0, 0.0)], lons=(0.0, 0.5))
    assert rows["Longitude"].tolist() == [0.4]


def test_era5_trouble_never_stops_the_night(monkeypatch):
    # Whatever goes wrong with Copernicus, the run goes on with the stored rain.
    def down(*args, **kwargs):
        raise RuntimeError("Copernicus is down")
    monkeypatch.setenv("CDSAPI_KEY", "x")
    monkeypatch.setattr(er.requests, "post", down)
    monkeypatch.setattr(er.requests, "get", down)
    assert er.start([(60.0, 10.0)], date(2026, 10, 12))().empty
    assert er.start([], date(2026, 10, 12))().empty


def test_one_order_covers_a_month_end():
    # Copernicus queues only a few orders per user: two per region at month ends meant eight
    # a night, and US West's were rejected (11 Oct 2026). A date range crosses months in one.
    days = pd.date_range("2026-09-28", "2026-10-02").date
    request = er.cds_request(days, (49.0, 71.5), (-25.0, 32.0))
    assert request["date"] == ["2026-09-28/2026-10-02"]
    assert not {"year", "month", "day"} & set(request)
    assert request["area"] == [71.5, -25.0, 49.0, 32.0]
    assert request["variable"] == ["total_precipitation"]


def _netcdf(path, hours, metres):
    with netCDF4.Dataset(path, "w") as nc:
        nc.createDimension("valid_time", len(hours))
        nc.createDimension("latitude", 1)
        nc.createDimension("longitude", 1)
        time = nc.createVariable("valid_time", "i8", ("valid_time",))
        time.units = "seconds since 1970-01-01"
        time[:] = [pd.Timestamp(hour).timestamp() for hour in hours]
        nc.createVariable("latitude", "f4", ("latitude",))[:] = [50.0]
        nc.createVariable("longitude", "f4", ("longitude",))[:] = [0.0]
        nc.createVariable("tp", "f4", ("valid_time", "latitude", "longitude"))[:] = [
            [[m]] for m in metres]
    return path


def test_cds_netcdf_is_read_in_millimetres(tmp_path):
    path = _netcdf(tmp_path / "tp.nc", ["2026-10-01 01:00", "2026-10-01 02:00"], [0.002, -1e-7])
    hourly, times, lats, lons = er.read_hourly([path])
    assert np.allclose(hourly[:, 0, 0], [2.0, 0.0])  # metres to mm, packing noise clipped
    assert list(times) == [pd.Timestamp("2026-10-01 01:00"), pd.Timestamp("2026-10-01 02:00")]


def test_orders_from_two_nights_count_each_hour_once(tmp_path):
    # Two nights' orders share 1 Oct; counted twice, the day would have 48 hours and drop.
    hours = _hours("2026-09-30 01:00", 48)
    older = _netcdf(tmp_path / "a.nc", hours[:36], [0.001] * 36)
    newer = _netcdf(tmp_path / "b.nc", hours[12:], [0.001] * 36)
    hourly, times, lats, lons = er.read_hourly([older, newer])
    assert list(times) == list(hours)
    row = er.local_day_rain(hourly, times, lats, lons, [(50.0, 0.0)], [DAY]).iloc[0]
    assert row["TotalPrecipitation_mm"] == 24.0


def test_without_a_key_rain_is_skipped(monkeypatch):
    monkeypatch.delenv("CDSAPI_KEY", raising=False)
    rows = er.start([(60.0, 10.0)], date(2026, 10, 8))
    assert rows().empty
